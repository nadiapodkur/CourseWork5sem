import type pg from 'pg';
import { type ForumRole, hasForumRole, outranks } from '../auth/roles.js';
import type { MemberClaims } from '../auth/tokens.js';
import { withTenant } from '../db/tenant.js';
import { HttpError } from '../middleware/error.js';
import { logAction } from './audit.js';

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
  author: { id: string; displayName: string; role: ForumRole };
  body: string;
  quoteOf: string | null;
  createdAt: string;
  updatedAt: string;
  /** How many members liked / disliked the post (shown separately, not as one sum). */
  likes: number;
  dislikes: number;
  /** The viewer's own reaction, or null (also for guests). */
  myReaction: 1 | -1 | null;
}

/** Reaction counters of one post as the viewer sees them. */
export type ReactionState = Pick<Post, 'likes' | 'dislikes' | 'myReaction'>;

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
  author_role: ForumRole;
  body: string;
  quote_of: string | null;
  created_at: Date;
  updated_at: Date;
  likes: number;
  dislikes: number;
  my_reaction: 1 | -1 | null;
}

/**
 * Post columns, the author's name, like and dislike counts and the viewer's own reaction.
 * `viewer` is the number of the query parameter holding the viewer's id (NULL for guests),
 * because each query places it at a different position.
 */
function postSelect(viewer: number): string {
  return `
  SELECT p.id, p.topic_id, p.author_id, m.display_name AS author_name, m.role AS author_role,
         p.body, p.quote_of, p.created_at, p.updated_at,
         (SELECT count(*)::int FROM reactions r WHERE r.post_id = p.id AND r.value = 1) AS likes,
         (SELECT count(*)::int FROM reactions r WHERE r.post_id = p.id AND r.value = -1) AS dislikes,
         (SELECT r.value FROM reactions r WHERE r.post_id = p.id AND r.member_id = $${viewer}::uuid) AS my_reaction
    FROM posts p
    JOIN members m ON m.id = p.author_id`;
}

function toPost(r: PostRow): Post {
  return {
    id: r.id,
    topicId: r.topic_id,
    author: { id: r.author_id, displayName: r.author_name, role: r.author_role },
    body: r.body,
    quoteOf: r.quote_of,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    likes: r.likes,
    dislikes: r.dislikes,
    myReaction: r.my_reaction,
  };
}

async function selectPost(client: pg.PoolClient, id: string, viewerId: string | null): Promise<Post> {
  const { rows } = await client.query<PostRow>(`${postSelect(2)} WHERE p.id = $1`, [id, viewerId]);
  return toPost(rows[0]!);
}

/**
 * Page `page` (1-based) of a topic's published posts, oldest first.
 * Offset pagination: page 3 skips (3 - 1) * 20 = 40 rows. `total` lets the
 * client compute the number of pages: ceil(total / pageSize).
 */
export async function listPosts(
  schema: string,
  topicId: string,
  page: number,
  viewerId: string | null,
): Promise<PostPage> {
  return withTenant(schema, async (client) => {
    const topic = await client.query('SELECT 1 FROM topics WHERE id = $1', [topicId]);
    if (!topic.rowCount) throw new HttpError(404, 'topic_not_found');

    const { rows: countRows } = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM posts WHERE topic_id = $1 AND status = 'published'`,
      [topicId],
    );
    const total = countRows[0]!.total;

    const { rows } = await client.query<PostRow>(
      `${postSelect(4)}
        WHERE p.topic_id = $1 AND p.status = 'published'
        ORDER BY p.created_at, p.id
        LIMIT $2 OFFSET $3`,
      [topicId, POSTS_PAGE_SIZE, (page - 1) * POSTS_PAGE_SIZE, viewerId],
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
    return selectPost(client, inserted.rows[0]!.id, actor.sub);
  });
}

/** Loads what the permission checks need: author, topic lock and whether it opens the topic. */
interface ChangeTarget {
  author_id: string;
  author_name: string;
  author_role: ForumRole;
  topic_id: string;
  locked: boolean;
  is_first: boolean;
}

async function loadForChange(client: pg.PoolClient, id: string): Promise<ChangeTarget> {
  const { rows } = await client.query<ChangeTarget>(
    `SELECT p.author_id, m.display_name AS author_name, m.role AS author_role, p.topic_id, t.locked,
            p.id = (SELECT f.id FROM posts f WHERE f.topic_id = p.topic_id
                     ORDER BY f.created_at, f.id LIMIT 1) AS is_first
       FROM posts p
       JOIN topics t ON t.id = p.topic_id
       JOIN members m ON m.id = p.author_id
      WHERE p.id = $1 AND p.status = 'published'`,
    [id],
  );
  const post = rows[0];
  if (!post) throw new HttpError(404, 'post_not_found');
  return post;
}

/**
 * The author may change their own post while the topic is open. Someone else's post
 * may be changed only by a moderator who outranks its author, so a moderator cannot
 * rewrite an admin's or the owner's words, and an admin cannot rewrite the owner's.
 */
function assertCanChange(actor: MemberClaims, post: ChangeTarget): void {
  const isModerator = hasForumRole(actor.role, 'moderator');
  if (post.author_id !== actor.sub && !(isModerator && outranks(actor.role, post.author_role))) {
    throw new HttpError(403, 'forbidden');
  }
  if (post.locked && !isModerator) throw new HttpError(403, 'topic_locked');
}

/** A moderator's change to someone else's post goes to the audit log; own edits do not. */
async function logModeration(
  client: pg.PoolClient,
  actor: MemberClaims,
  action: 'post.edit' | 'post.delete',
  id: string,
  post: ChangeTarget,
): Promise<void> {
  if (post.author_id === actor.sub) return;
  await logAction(client, actor.sub, action, { type: 'post', id }, {
    authorId: post.author_id,
    authorName: post.author_name,
    topicId: post.topic_id,
  });
}

export async function updatePost(schema: string, actor: MemberClaims, id: string, body: string): Promise<Post> {
  return withTenant(schema, async (client) => {
    const post = await loadForChange(client, id);
    assertCanChange(actor, post);
    await client.query('UPDATE posts SET body = $1, updated_at = now() WHERE id = $2', [body, id]);
    await logModeration(client, actor, 'post.edit', id, post);
    return selectPost(client, id, actor.sub);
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
    await logModeration(client, actor, 'post.delete', id, post);
  });
}

/**
 * Sets the viewer's reaction to a post (👍 = 1, 👎 = −1) or removes it (`null`).
 * The (post_id, member_id) primary key keeps one reaction per member; `ON CONFLICT`
 * turns a second click into an update instead of a duplicate.
 */
export async function setReaction(
  schema: string,
  actor: MemberClaims,
  postId: string,
  value: 1 | -1 | null,
): Promise<ReactionState> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<{ author_id: string }>(
      `SELECT author_id FROM posts WHERE id = $1 AND status = 'published'`,
      [postId],
    );
    const post = rows[0];
    if (!post) throw new HttpError(404, 'post_not_found');
    if (post.author_id === actor.sub) throw new HttpError(403, 'own_post');

    if (value === null) {
      await client.query('DELETE FROM reactions WHERE post_id = $1 AND member_id = $2', [postId, actor.sub]);
    } else {
      await client.query(
        `INSERT INTO reactions (post_id, member_id, value) VALUES ($1, $2, $3)
         ON CONFLICT (post_id, member_id) DO UPDATE SET value = EXCLUDED.value`,
        [postId, actor.sub, value],
      );
    }
    const fresh = await selectPost(client, postId, actor.sub);
    return { likes: fresh.likes, dislikes: fresh.dislikes, myReaction: fresh.myReaction };
  });
}
