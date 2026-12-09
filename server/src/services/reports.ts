import type { MemberClaims } from '../auth/tokens.js';
import { withTenant } from '../db/tenant.js';
import { HttpError } from '../middleware/error.js';
import { logAction } from './audit.js';

/**
 * Reports (ТЗ п. 4.1.4): members flag posts, moderators work through the queue.
 * A moderator either dismisses a report or removes the post; removing the post
 * closes every open report on it at once.
 */

export type ReportStatus = 'open' | 'resolved' | 'dismissed';

/** A report as the moderation queue shows it: the report plus enough of the post to judge it. */
export interface Report {
  id: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  reporter: { id: string; displayName: string } | null;
  post: {
    id: string;
    body: string;
    author: { id: string; displayName: string };
    topic: { id: string; title: string };
  };
}

interface ReportRow {
  id: string;
  reason: string;
  status: ReportStatus;
  created_at: Date;
  reporter_id: string | null;
  reporter_name: string | null;
  post_id: string;
  post_body: string;
  author_id: string;
  author_name: string;
  topic_id: string;
  topic_title: string;
}

function toReport(r: ReportRow): Report {
  return {
    id: r.id,
    reason: r.reason,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    reporter: r.reporter_id ? { id: r.reporter_id, displayName: r.reporter_name ?? '' } : null,
    post: {
      id: r.post_id,
      body: r.post_body,
      author: { id: r.author_id, displayName: r.author_name },
      topic: { id: r.topic_id, title: r.topic_title },
    },
  };
}

/** Files a report. 409 if this member already has an open report on the post. */
export async function createReport(
  schema: string,
  actor: MemberClaims,
  input: { postId: string; reason: string },
): Promise<{ id: string }> {
  return withTenant(schema, async (client) => {
    const post = await client.query(`SELECT 1 FROM posts WHERE id = $1 AND status = 'published'`, [input.postId]);
    if (!post.rowCount) throw new HttpError(404, 'post_not_found');

    // ON CONFLICT targets the partial unique index from migration 002.
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO reports (post_id, reporter_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (post_id, reporter_id) WHERE status = 'open' DO NOTHING
       RETURNING id`,
      [input.postId, actor.sub, input.reason],
    );
    if (!rows[0]) throw new HttpError(409, 'already_reported');
    return rows[0];
  });
}

/** The moderation queue: reports with the given status, oldest first. */
export async function listReports(schema: string, status: ReportStatus): Promise<Report[]> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<ReportRow>(
      `SELECT r.id, r.reason, r.status, r.created_at,
              r.reporter_id, rm.display_name AS reporter_name,
              p.id AS post_id, p.body AS post_body,
              p.author_id, am.display_name AS author_name,
              t.id AS topic_id, t.title AS topic_title
         FROM reports r
         JOIN posts p ON p.id = r.post_id
         JOIN topics t ON t.id = p.topic_id
         JOIN members am ON am.id = p.author_id
         LEFT JOIN members rm ON rm.id = r.reporter_id
        WHERE r.status = $1
        ORDER BY r.created_at
        LIMIT 200`,
      [status],
    );
    return rows.map(toReport);
  });
}

/**
 * Closes an open report. `dismiss` keeps the post; `delete_post` soft-deletes it
 * and resolves every other open report on the same post.
 */
export async function resolveReport(
  schema: string,
  actor: MemberClaims,
  id: string,
  action: 'dismiss' | 'delete_post',
): Promise<void> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<{ post_id: string; status: ReportStatus; is_first: boolean }>(
      `SELECT r.post_id, r.status,
              p.id = (SELECT f.id FROM posts f WHERE f.topic_id = p.topic_id
                       ORDER BY f.created_at, f.id LIMIT 1) AS is_first
         FROM reports r
         JOIN posts p ON p.id = r.post_id
        WHERE r.id = $1`,
      [id],
    );
    const report = rows[0];
    if (!report) throw new HttpError(404, 'report_not_found');
    if (report.status !== 'open') throw new HttpError(409, 'report_closed');

    if (action === 'dismiss') {
      await client.query(`UPDATE reports SET status = 'dismissed' WHERE id = $1`, [id]);
      await logAction(client, actor.sub, 'report.dismiss', { type: 'report', id });
      return;
    }

    // The first post is the topic itself: a moderator deletes the topic instead.
    if (report.is_first) throw new HttpError(409, 'post_is_topic_start');
    await client.query(`UPDATE posts SET status = 'deleted', updated_at = now() WHERE id = $1`, [report.post_id]);
    await client.query(`UPDATE reports SET status = 'resolved' WHERE post_id = $1 AND status = 'open'`, [
      report.post_id,
    ]);
    await logAction(client, actor.sub, 'post.delete', { type: 'post', id: report.post_id }, { reportId: id });
  });
}
