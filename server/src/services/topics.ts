import type pg from 'pg';
import { withTenant } from '../db/tenant.js';
import { HttpError } from '../middleware/error.js';

/**
 * Forum topics (ТЗ п. 4.1.3): a discussion inside a section.
 * A topic has no body of its own — its text is the first post, so every
 * message in a topic can be edited, reported and reacted to the same way.
 */

/** Topic as returned by the API. */
export interface Topic {
  id: string;
  sectionId: string;
  title: string;
  pinned: boolean;
  locked: boolean;
  author: { id: string; displayName: string };
  postCount: number;
  createdAt: string;
}

export interface CreateTopicInput {
  sectionId: string;
  title: string;
  body: string;
}

interface TopicRow {
  id: string;
  section_id: string;
  title: string;
  pinned: boolean;
  locked: boolean;
  author_id: string;
  author_name: string;
  post_count: number;
  created_at: Date;
}

/**
 * Topic columns plus the author's name and the number of visible posts.
 * `count(*)` is a bigint, which `pg` returns as a string — hence `::int`.
 */
const TOPIC_SELECT = `
  SELECT t.id, t.section_id, t.title, t.pinned, t.locked, t.created_at,
         t.author_id, m.display_name AS author_name,
         (SELECT count(*)::int FROM posts p
           WHERE p.topic_id = t.id AND p.status = 'published') AS post_count
    FROM topics t
    JOIN members m ON m.id = t.author_id`;

function toTopic(r: TopicRow): Topic {
  return {
    id: r.id,
    sectionId: r.section_id,
    title: r.title,
    pinned: r.pinned,
    locked: r.locked,
    author: { id: r.author_id, displayName: r.author_name },
    postCount: r.post_count,
    createdAt: r.created_at.toISOString(),
  };
}

/** 404 unless the section exists and is visible to everyone. */
async function assertSection(client: pg.PoolClient, sectionId: string): Promise<void> {
  const { rowCount } = await client.query(
    `SELECT 1 FROM sections WHERE id = $1 AND visibility = 'public'`,
    [sectionId],
  );
  if (!rowCount) throw new HttpError(404, 'section_not_found');
}

/** Topics of a section: pinned first, then newest (matches `topics_section_idx`). */
export async function listTopics(schema: string, sectionId: string): Promise<Topic[]> {
  return withTenant(schema, async (client) => {
    await assertSection(client, sectionId);
    const { rows } = await client.query<TopicRow>(
      `${TOPIC_SELECT}
        WHERE t.section_id = $1
        ORDER BY t.pinned DESC, t.created_at DESC
        LIMIT 100`,
      [sectionId],
    );
    return rows.map(toTopic);
  });
}

export async function getTopic(schema: string, id: string): Promise<Topic> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<TopicRow>(`${TOPIC_SELECT} WHERE t.id = $1`, [id]);
    const row = rows[0];
    if (!row) throw new HttpError(404, 'topic_not_found');
    return toTopic(row);
  });
}

/**
 * Creates the topic and its first post. Both inserts share the transaction
 * opened by `withTenant`, so a failure leaves no topic without posts.
 * `authorId` comes from the verified token, never from the request body.
 */
export async function createTopic(schema: string, authorId: string, input: CreateTopicInput): Promise<Topic> {
  return withTenant(schema, async (client) => {
    await assertSection(client, input.sectionId);

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO topics (section_id, author_id, title)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [input.sectionId, authorId, input.title],
    );
    const topicId = rows[0]!.id;

    await client.query(
      `INSERT INTO posts (topic_id, author_id, body) VALUES ($1, $2, $3)`,
      [topicId, authorId, input.body],
    );

    const created = await client.query<TopicRow>(`${TOPIC_SELECT} WHERE t.id = $1`, [topicId]);
    return toTopic(created.rows[0]!);
  });
}
