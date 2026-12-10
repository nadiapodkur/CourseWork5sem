import type pg from 'pg';
import { withTenant } from '../db/tenant.js';

/**
 * Audit log (ТЗ п. 4.1.4): who did what to whom. Written inside the same
 * transaction as the action itself, so an action is never left unrecorded
 * and a failed action never leaves a log entry behind.
 */
export async function logAction(
  client: pg.PoolClient,
  actorId: string | null,
  action: string,
  target: { type: string; id: string | null },
  details: Record<string, unknown> = {},
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log (actor_id, action, target_type, target_id, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [actorId, action, target.type, target.id, JSON.stringify(details)],
  );
}

export const AUDIT_PAGE_SIZE = 50;

/** A journal entry as the admin page shows it: who did what to whom, and when. */
export interface AuditEntry {
  id: string;
  action: string;
  actor: { id: string; displayName: string } | null;
  target: { type: string; id: string | null; displayName: string | null };
  details: Record<string, unknown>;
  createdAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  actor_id: string | null;
  actor_name: string | null;
  target_type: string;
  target_id: string | null;
  target_name: string | null;
  details: Record<string, unknown>;
  created_at: Date;
}

/**
 * One page of the audit log, newest first. For member targets the member's name is
 * joined in, so the page can say "Moderator banned Stranger" instead of showing ids.
 */
export async function listAudit(
  schema: string,
  page: number,
): Promise<{ entries: AuditEntry[]; page: number; pageSize: number; total: number }> {
  return withTenant(schema, async (client) => {
    const { rows: countRows } = await client.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM audit_log',
    );
    const { rows } = await client.query<AuditRow>(
      `SELECT a.id::text AS id, a.action, a.actor_id, am.display_name AS actor_name,
              a.target_type, a.target_id, tm.display_name AS target_name,
              a.details, a.created_at
         FROM audit_log a
         LEFT JOIN members am ON am.id = a.actor_id
         LEFT JOIN members tm ON a.target_type = 'member' AND tm.id = a.target_id
        ORDER BY a.id DESC
        LIMIT $1 OFFSET $2`,
      [AUDIT_PAGE_SIZE, (page - 1) * AUDIT_PAGE_SIZE],
    );
    return {
      entries: rows.map((r) => ({
        id: r.id,
        action: r.action,
        actor: r.actor_id ? { id: r.actor_id, displayName: r.actor_name ?? '' } : null,
        target: { type: r.target_type, id: r.target_id, displayName: r.target_name },
        details: r.details,
        createdAt: r.created_at.toISOString(),
      })),
      page,
      pageSize: AUDIT_PAGE_SIZE,
      total: countRows[0]!.total,
    };
  });
}
