import type pg from 'pg';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { hashToken, randomToken, signAccessToken, type PlatformRole } from '../auth/tokens.js';
import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { parseDuration } from '../lib/duration.js';
import type { Mailer } from '../lib/mailer.js';
import { HttpError } from '../middleware/error.js';

/** Public shape of a platform account (never includes the password hash). */
export interface PlatformUser {
  id: string;
  email: string;
  displayName: string;
  role: PlatformRole;
  emailVerified: boolean;
  createdAt: string;
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: PlatformRole;
  email_verified: boolean;
  created_at: Date;
  password_hash: string | null;
}

export interface Session {
  user: PlatformUser;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

const USER_COLUMNS = 'id, email, display_name, role, email_verified, created_at, password_hash';
const EMAIL_TOKEN_TTL = { verify_email: parseDuration('24h'), reset_password: parseDuration('1h') };

function toUser(row: UserRow): PlatformUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    emailVerified: row.email_verified,
    createdAt: row.created_at.toISOString(),
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Issues an access token plus a new refresh token stored (hashed) in the database. */
async function startSession(db: pg.Pool | pg.PoolClient, row: UserRow): Promise<Session> {
  const user = toUser(row);
  const refreshToken = randomToken();
  const refreshExpiresAt = new Date(Date.now() + parseDuration(config.JWT_REFRESH_TTL));
  await db.query(
    'INSERT INTO public.refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [user.id, hashToken(refreshToken), refreshExpiresAt],
  );
  const accessToken = await signAccessToken({
    sub: user.id,
    role: user.role,
    emailVerified: user.emailVerified,
  });
  return { user, accessToken, refreshToken, refreshExpiresAt };
}

/** Creates a one-time email token and returns the raw value for the link. */
async function createEmailToken(
  db: pg.Pool | pg.PoolClient,
  userId: string,
  purpose: keyof typeof EMAIL_TOKEN_TTL,
): Promise<string> {
  const token = randomToken();
  await db.query(
    `INSERT INTO public.email_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, purpose, hashToken(token), new Date(Date.now() + EMAIL_TOKEN_TTL[purpose])],
  );
  return token;
}

async function sendVerificationEmail(mailer: Mailer, user: PlatformUser, token: string) {
  const link = `${config.CLIENT_ORIGIN}/verify-email?token=${token}`;
  await mailer.send({
    to: user.email,
    subject: 'Підтвердіть email / Confirm your email',
    text: `Вітаємо, ${user.displayName}!\n\nПідтвердіть адресу: ${link}\n\nConfirm your address: ${link}`,
  });
}

export async function register(
  mailer: Mailer,
  input: { email: string; password: string; displayName: string },
): Promise<Session> {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);

  const { session, token } = await withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM public.platform_users WHERE email = $1', [email]);
    if (existing.rowCount) throw new HttpError(409, 'email_taken');

    const { rows } = await client.query<UserRow>(
      `INSERT INTO public.platform_users (email, password_hash, display_name)
       VALUES ($1, $2, $3) RETURNING ${USER_COLUMNS}`,
      [email, passwordHash, input.displayName.trim()],
    );
    const row = rows[0]!;
    const token = await createEmailToken(client, row.id, 'verify_email');
    return { session: await startSession(client, row), token };
  });

  await sendVerificationEmail(mailer, session.user, token);
  return session;
}

export async function login(input: { email: string; password: string }): Promise<Session> {
  const { rows } = await pool.query<UserRow>(
    `SELECT ${USER_COLUMNS} FROM public.platform_users WHERE email = $1`,
    [normalizeEmail(input.email)],
  );
  const row = rows[0];
  const ok = await verifyPassword(input.password, row?.password_hash ?? null);
  if (!row || !ok) throw new HttpError(401, 'invalid_credentials');
  return startSession(pool, row);
}

/**
 * Exchanges a refresh token for a new pair (rotation).
 * Re-using an already-rotated token revokes every session of that user (token theft signal).
 */
export async function refresh(rawToken: string): Promise<Session> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{
      id: string;
      user_id: string;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT id, user_id, expires_at, revoked_at FROM public.refresh_tokens
        WHERE token_hash = $1 FOR UPDATE`,
      [hashToken(rawToken)],
    );
    const token = rows[0];
    if (!token) throw new HttpError(401, 'invalid_refresh_token');

    if (token.revoked_at) {
      await client.query(
        'UPDATE public.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [token.user_id],
      );
      // Commit the mass revocation, then report the failure.
      return null;
    }
    if (token.expires_at.getTime() < Date.now()) throw new HttpError(401, 'invalid_refresh_token');

    const user = await client.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM public.platform_users WHERE id = $1`,
      [token.user_id],
    );
    const session = await startSession(client, user.rows[0]!);
    await client.query(
      `UPDATE public.refresh_tokens
          SET revoked_at = now(),
              replaced_by = (SELECT id FROM public.refresh_tokens WHERE token_hash = $2)
        WHERE id = $1`,
      [token.id, hashToken(session.refreshToken)],
    );
    return session;
  }).then((session) => {
    if (!session) throw new HttpError(401, 'invalid_refresh_token');
    return session;
  });
}

export async function logout(rawToken: string): Promise<void> {
  await pool.query(
    'UPDATE public.refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
    [hashToken(rawToken)],
  );
}

export async function getUser(id: string): Promise<PlatformUser> {
  const { rows } = await pool.query<UserRow>(
    `SELECT ${USER_COLUMNS} FROM public.platform_users WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw new HttpError(404, 'user_not_found');
  return toUser(rows[0]);
}

/** Marks a one-time email token as used and returns its user id. Throws if invalid/expired/used. */
async function consumeEmailToken(
  client: pg.PoolClient,
  rawToken: string,
  purpose: keyof typeof EMAIL_TOKEN_TTL,
): Promise<string> {
  const { rows } = await client.query<{ user_id: string }>(
    `UPDATE public.email_tokens SET used_at = now()
      WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [hashToken(rawToken), purpose],
  );
  if (!rows[0]) throw new HttpError(400, 'invalid_or_expired_token');
  return rows[0].user_id;
}

export async function verifyEmail(rawToken: string): Promise<void> {
  await withTransaction(async (client) => {
    const userId = await consumeEmailToken(client, rawToken, 'verify_email');
    await client.query('UPDATE public.platform_users SET email_verified = TRUE WHERE id = $1', [userId]);
  });
}

export async function resendVerification(mailer: Mailer, userId: string): Promise<void> {
  const user = await getUser(userId);
  if (user.emailVerified) return;
  const token = await createEmailToken(pool, userId, 'verify_email');
  await sendVerificationEmail(mailer, user, token);
}

/** Always succeeds from the caller's view, so it cannot be used to discover registered emails. */
export async function requestPasswordReset(mailer: Mailer, email: string): Promise<void> {
  const { rows } = await pool.query<UserRow>(
    `SELECT ${USER_COLUMNS} FROM public.platform_users WHERE email = $1`,
    [normalizeEmail(email)],
  );
  const row = rows[0];
  if (!row) return;
  const token = await createEmailToken(pool, row.id, 'reset_password');
  const link = `${config.CLIENT_ORIGIN}/reset-password?token=${token}`;
  await mailer.send({
    to: row.email,
    subject: 'Відновлення пароля / Password reset',
    text: `Щоб задати новий пароль, перейдіть за посиланням (діє 1 год): ${link}\n\nReset your password (valid for 1 hour): ${link}`,
  });
}

/** Sets a new password and signs the user out everywhere. */
export async function resetPassword(rawToken: string, newPassword: string): Promise<void> {
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(async (client) => {
    const userId = await consumeEmailToken(client, rawToken, 'reset_password');
    await client.query('UPDATE public.platform_users SET password_hash = $2 WHERE id = $1', [
      userId,
      passwordHash,
    ]);
    await client.query(
      'UPDATE public.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    );
  });
}
