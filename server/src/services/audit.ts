import type pg from 'pg';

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
