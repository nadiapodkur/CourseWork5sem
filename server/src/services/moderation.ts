import type pg from 'pg';
import { outranks, type ForumRole } from '../auth/roles.js';
import type { MemberClaims } from '../auth/tokens.js';
import { withTenant } from '../db/tenant.js';
import { HttpError } from '../middleware/error.js';
import { logAction } from './audit.js';
import { MEMBER_COLUMNS, toMember, type Member, type MemberRow } from './members.js';

/**
 * Member moderation (ТЗ п. 4.1.4): bans and role changes.
 * One rule covers every case: you may act only on someone whose role is
 * strictly below yours (`outranks`). That also rules out acting on yourself.
 */

/** Roles a moderator panel may hand out; `owner` is set only at provisioning. */
export type AssignableRole = Exclude<ForumRole, 'owner'>;

export async function listMembers(schema: string): Promise<Member[]> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<MemberRow>(
      `SELECT ${MEMBER_COLUMNS} FROM members ORDER BY created_at LIMIT 500`,
    );
    return rows.map(toMember);
  });
}

/** Loads the target member and checks that the actor outranks them. */
async function loadTarget(client: pg.PoolClient, actor: MemberClaims, id: string): Promise<MemberRow> {
  const { rows } = await client.query<MemberRow>(`SELECT ${MEMBER_COLUMNS} FROM members WHERE id = $1`, [id]);
  const target = rows[0];
  if (!target) throw new HttpError(404, 'member_not_found');
  if (!outranks(actor.role, target.role)) throw new HttpError(403, 'forbidden');
  return target;
}

async function updated(client: pg.PoolClient, id: string): Promise<Member> {
  const { rows } = await client.query<MemberRow>(`SELECT ${MEMBER_COLUMNS} FROM members WHERE id = $1`, [id]);
  return toMember(rows[0]!);
}

/** Bans a member for `days` days (36500 ≈ permanently). */
export async function banMember(
  schema: string,
  actor: MemberClaims,
  id: string,
  input: { days: number; reason?: string | undefined },
): Promise<Member> {
  return withTenant(schema, async (client) => {
    await loadTarget(client, actor, id);
    await client.query(
      `UPDATE members SET banned_until = now() + make_interval(days => $1) WHERE id = $2`,
      [input.days, id],
    );
    await logAction(client, actor.sub, 'member.ban', { type: 'member', id }, {
      days: input.days,
      reason: input.reason ?? null,
    });
    return updated(client, id);
  });
}

export async function unbanMember(schema: string, actor: MemberClaims, id: string): Promise<Member> {
  return withTenant(schema, async (client) => {
    await loadTarget(client, actor, id);
    await client.query('UPDATE members SET banned_until = NULL WHERE id = $1', [id]);
    await logAction(client, actor.sub, 'member.unban', { type: 'member', id });
    return updated(client, id);
  });
}

/**
 * Changes a member's role. The actor must outrank both the member's current
 * role and the new one: an admin can make moderators, only the owner can make admins.
 */
export async function setMemberRole(
  schema: string,
  actor: MemberClaims,
  id: string,
  role: AssignableRole,
): Promise<Member> {
  return withTenant(schema, async (client) => {
    const target = await loadTarget(client, actor, id);
    if (!outranks(actor.role, role)) throw new HttpError(403, 'forbidden');
    await client.query('UPDATE members SET role = $1 WHERE id = $2', [role, id]);
    await logAction(client, actor.sub, 'member.role', { type: 'member', id }, { from: target.role, to: role });
    return updated(client, id);
  });
}
