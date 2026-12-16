import { hashPassword, verifyPassword } from "../auth/password.js";
import type { ForumRole } from "../auth/roles.js";
import { signMemberToken } from "../auth/tokens.js";
import { withTenant } from "../db/tenant.js";
import { HttpError } from "../middleware/error.js";
import { normalizeEmail } from "./auth.js";

export interface Member {
  id: string;
  email: string;
  displayName: string;
  role: ForumRole;
  /** Set while the member is (or was) banned; compare with now to know if the ban is active. */
  bannedUntil: string | null;
  createdAt: string;
}

export interface MemberSession {
  member: Member;
  token: string;
}

export interface MemberRow {
  id: string;
  email: string;
  display_name: string;
  role: ForumRole;
  banned_until: Date | null;
  created_at: Date;
}

export const MEMBER_COLUMNS = 'id, email, display_name, role, banned_until, created_at';

export function toMember(r: MemberRow): Member {
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    role: r.role,
    bannedUntil: r.banned_until ? r.banned_until.toISOString() : null,
    createdAt: r.created_at.toISOString(),
  };
}

async function startSession(tenant: string, row: MemberRow): Promise<MemberSession> {
  const token = await signMemberToken(tenant, { sub: row.id, role: row.role });
  return { member: toMember(row), token };
}

export async function registerMember(
  tenant: { id: string; schemaName: string},
  input: { email: string; password: string; displayName: string},
): Promise<MemberSession> {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);

  const row = await withTenant(tenant.schemaName, async (client) => {
    const existing = await client.query(`
      SELECT 1 FROM members WHERE email = $1
    `, [email]);
    if(existing.rowCount) throw new HttpError(409, 'email_taken');

    const { rows } = await client.query<MemberRow>(`
      INSERT INTO members (email, password_hash, display_name)
      VALUES ($1, $2, $3)
      RETURNING ${MEMBER_COLUMNS}
    `, [email, passwordHash, input.displayName.trim(), ]);
    return rows[0]!;
  });

  return startSession(tenant.id, row);
}

export async function loginMember(
  tenant: { id: string; schemaName: string},
  input: { email: string; password: string},
): Promise<MemberSession> {
  const row = await withTenant(tenant.schemaName, async (client) => {
    const { rows } = await client.query<MemberRow & { password_hash: string | null; banned: boolean }>(`
      SELECT ${MEMBER_COLUMNS}, password_hash,
        (banned_until IS NOT NULL AND banned_until > now()) AS banned
      FROM members WHERE email = $1
    `, [normalizeEmail(input.email)]);
    return rows[0];
  });

  const ok = await verifyPassword(input.password, row?.password_hash ?? null);
  if (!row || !ok) throw new HttpError(401, 'invalid_credentials');
  if (row.banned) throw new HttpError(403, 'banned');
  return startSession(tenant.id, row);
}

export async function getMember(schemaName: string, id: string): Promise<Member> {
  return withTenant(schemaName, async (client) => {
    const { rows } = await client.query<MemberRow>(`
      SELECT ${MEMBER_COLUMNS}
      FROM members WHERE id = $1
    `, [id]);
    const row = rows[0];
    if (!row) throw new HttpError(404, 'member_not_found');
    return toMember(row);
  });
}

/**
 * Current role and ban state, read on every request that carries a member token.
 * The token proves who the member is; the database says what they may do now,
 * so a ban or a role change takes effect immediately instead of after 15 minutes.
 */
export async function getMemberStatus(
  schemaName: string,
  id: string,
): Promise<{ role: ForumRole; banned: boolean } | null> {
  return withTenant(schemaName, async (client) => {
    const { rows } = await client.query<{ role: ForumRole; banned: boolean }>(
      `SELECT role, (banned_until IS NOT NULL AND banned_until > now()) AS banned
         FROM members WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  });
}
