import type pg from 'pg';
import { hasForumRole } from '../auth/roles.js';
import type { MemberClaims } from '../auth/tokens.js';
import { withTenant } from '../db/tenant.js';
import { HttpError } from '../middleware/error.js';

/**
 * Posts (ТЗ п. 4.1.3): messages inside a topic. The first post is the topic's text.
 * Deleting a post is a soft delete (`status = 'deleted'`): the row stays, so
 * quotes keep pointing somewhere and moderators can still see what was removed.
 */

export const POSTS_PAGE_SIZE = 20;

/** Post as returned by the API. */
export interface Post {
  id: string;
  topicId: string;
  author: { id: string; displayName: string };
  body: string;
  quoteOf: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One page of a topic's posts plus what the client needs to draw page links. */
export interface PostPage {
  posts: Post[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CreatePostInput {
  topicId: string;
  body: string;
  quoteOf?: string | undefined;
}

interface PostRow {
  id: string;
  topic_id: string;
  author_id: string;
  author_name: string;
  body: string;
  quote_of: string | null;
  created_at: Date;
  updated_at: Date;
}

const POST_SELECT = `
  SELECT p.id, p.topic_id, p.author_id, m.display_name AS author_name,
         p.body, p.quote_of, p.created_at, p.updated_at
    FROM posts p
    JOIN members m ON m.id = p.author_id`;

function toPost(r: PostRow): Post {
  return {
    id: r.id,
    topicId: r.topic_id,
    author: { id: r.author_id, displayName: r.author_name },
    body: r.body,
    quoteOf: r.quote_of,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

async function selectPost(client: pg.PoolClient, id: string): Promise<Post> {
  const { rows } = await client.query<PostRow>(`${POST_SELECT} WHERE p.id = $1`, [id]);
  return toPost(rows[0]!);
}

/**
 * Page `page` (1-based) of a topic's published posts, oldest first.
 * Offset pagination: page 3 skips (3 - 1) * 20 = 40 rows. `total` lets the
 * client compute the number of pages: ceil(total / pageSize).
 */
export async function listPosts(schema: string, topicId: string, page: number): Promise<PostPage> {
  return withTenant(schema, async (client) => {
    const topic = await client.query('SELECT 1 FROM topics WHERE id = $1', [topicId]);
    if (!topic.rowCount) throw new HttpError(404, 'topic_not_found');

    const { rows: countRows } = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM posts WHERE topic_id = $1 AND status = 'published'`,
      [topicId],
    );
    const total = countRows[0]!.total;

    const { rows } = await client.query<PostRow>(
      `${POST_SELECT}
        WHERE p.topic_id = $1 AND p.status = 'published'
        ORDER BY p.created_at, p.id
        LIMIT $2 OFFSET $3`,
      [topicId, POSTS_PAGE_SIZE, (page - 1) * POSTS_PAGE_SIZE],
    );
    return { posts: rows.map(toPost), page, pageSize: POSTS_PAGE_SIZE, total };
  });
}

/** Replies to a topic. Nobody but moderators may write in a locked topic. */
export async function createPost(schema: string, actor: MemberClaims, input: CreatePostInput): Promise<Post> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<{ locked: boolean }>('SELECT locked FROM topics WHERE id = $1', [
      input.topicId,
    ]);
    const topic = rows[0];
    if (!topic) throw new HttpError(404, 'topic_not_found');
    if (topic.locked && !hasForumRole(actor.role, 'moderator')) {
      throw new HttpError(403, 'topic_locked');
    }

    if (input.quoteOf) {
      const quoted = await client.query(
        `SELECT 1 FROM posts WHERE id = $1 AND topic_id = $2 AND status = 'published'`,
        [input.quoteOf, input.topicId],
      );
      if (!quoted.rowCount) throw new HttpError(400, 'quote_not_found');
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO posts (topic_id, author_id, body, quote_of)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [input.topicId, actor.sub, input.body, input.quoteOf ?? null],
    );
    return selectPost(client, inserted.rows[0]!.id);
  });
}

/** Loads what the permission checks need: author, topic lock and whether it opens the topic. */
async function loadForChange(client: pg.PoolClient, id: string) {
  const { rows } = await client.query<{ author_id: string; locked: boolean; is_first: boolean }>(
    `SELECT p.author_id, t.locked,
            p.id = (SELECT f.id FROM posts f WHERE f.topic_id = p.topic_id
                     ORDER BY f.created_at, f.id LIMIT 1) AS is_first
       FROM posts p
       JOIN topics t ON t.id = p.topic_id
      WHERE p.id = $1 AND p.status = 'published'`,
    [id],
  );
  const post = rows[0];
  if (!post) throw new HttpError(404, 'post_not_found');
  return post;
}

/** Same rule as topics: the author while the topic is open, moderators always. */
function assertCanChange(actor: MemberClaims, post: { author_id: string; locked: boolean }): void {
  const isModerator = hasForumRole(actor.role, 'moderator');
  if (post.author_id !== actor.sub && !isModerator) throw new HttpError(403, 'forbidden');
  if (post.locked && !isModerator) throw new HttpError(403, 'topic_locked');
}

export async function updatePost(schema: string, actor: MemberClaims, id: string, body: string): Promise<Post> {
  return withTenant(schema, async (client) => {
    assertCanChange(actor, await loadForChange(client, id));
    await client.query('UPDATE posts SET body = $1, updated_at = now() WHERE id = $2', [body, id]);
    return selectPost(client, id);
  });
}

/**
 * Soft-deletes a post. The first post is the topic itself — to remove it,
 * delete the topic instead (which has its own rules).
 */
export async function deletePost(schema: string, actor: MemberClaims, id: string): Promise<void> {
  return withTenant(schema, async (client) => {
    const post = await loadForChange(client, id);
    assertCanChange(actor, post);
    if (post.is_first) throw new HttpError(409, 'post_is_topic_start');
    await client.query(`UPDATE posts SET status = 'deleted', updated_at = now() WHERE id = $1`, [id]);
  });
}
