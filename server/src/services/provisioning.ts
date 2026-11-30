import { randomUUID } from 'node:crypto';
import { pool } from '../db/pool.js';
import { migrateSchema } from '../db/migrate.js';
import { tenantSchemaName, withTenant } from '../db/tenant.js';
import { checkSubdomainFormat, type SubdomainProblem } from '../lib/subdomain.js';
import { HttpError } from '../middleware/error.js';

export type TenantStatus = 'provisioning' | 'active' | 'blocked' | 'failed';

/** Forum as shown to its owner or a platform admin. */
export interface Forum {
  id: string;
  name: string;
  subdomain: string;
  planCode: string;
  status: TenantStatus;
  createdAt: string;
  provisionedAt: string | null;
}

interface TenantRow {
  id: string;
  name: string;
  subdomain: string;
  plan_code: string;
  status: TenantStatus;
  created_at: Date;
  provisioned_at: Date | null;
}

const TENANT_COLUMNS = 'id, name, subdomain, plan_code, status, created_at, provisioned_at';

function toForum(r: TenantRow): Forum {
  return {
    id: r.id,
    name: r.name,
    subdomain: r.subdomain,
    planCode: r.plan_code,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    provisionedAt: r.provisioned_at?.toISOString() ?? null,
  };
}

export type SubdomainAvailability =
  | { available: true }
  | { available: false; reason: SubdomainProblem | 'taken' };

/** Format, reserved-name and uniqueness check used by the sign-up form (live) and on create. */
export async function checkSubdomain(subdomain: string): Promise<SubdomainAvailability> {
  const problem = checkSubdomainFormat(subdomain);
  if (problem) return { available: false, reason: problem };
  const { rowCount } = await pool.query('SELECT 1 FROM public.tenants WHERE subdomain = $1', [subdomain]);
  return rowCount ? { available: false, reason: 'taken' } : { available: true };
}

export async function listOwnerForums(ownerId: string): Promise<Forum[]> {
  const { rows } = await pool.query<TenantRow>(
    `SELECT ${TENANT_COLUMNS} FROM public.tenants WHERE owner_id = $1 ORDER BY created_at DESC`,
    [ownerId],
  );
  return rows.map(toForum);
}

/**
 * Creates a forum and provisions its schema (ТЗ F1):
 *  1. registers the tenant as `provisioning`;
 *  2. creates schema `tenant_<id>` and runs all tenant migrations in it;
 *  3. copies the owner in as the forum's `owner` member and adds a starter section;
 *  4. marks the tenant `active`.
 * On failure the half-built schema is dropped and the tenant is marked `failed`.
 */
export async function createForum(
  ownerId: string,
  input: { name: string; subdomain: string; planCode: string },
): Promise<{ forum: Forum; durationMs: number }> {
  const started = performance.now();

  const owner = await pool.query<{
    email: string;
    password_hash: string | null;
    display_name: string;
    email_verified: boolean;
  }>(
    'SELECT email, password_hash, display_name, email_verified FROM public.platform_users WHERE id = $1',
    [ownerId],
  );
  const o = owner.rows[0];
  if (!o) throw new HttpError(404, 'user_not_found');
  if (!o.email_verified) throw new HttpError(403, 'email_not_verified');

  // Paid plans need Stripe checkout first (later stage); only Free can be created directly.
  if (input.planCode !== 'free') throw new HttpError(402, 'payment_required');

  const availability = await checkSubdomain(input.subdomain);
  if (!availability.available) throw new HttpError(409, `subdomain_${availability.reason}`);

  const id = randomUUID();
  const schema = tenantSchemaName(id);

  await pool.query(
    `INSERT INTO public.tenants (id, owner_id, subdomain, schema_name, name, plan_code, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'provisioning')`,
    [id, ownerId, input.subdomain, schema, input.name.trim(), input.planCode],
  );

  try {
    await migrateSchema(schema, 'tenant');
    await withTenant(schema, async (client) => {
      await client.query(
        `INSERT INTO members (email, password_hash, display_name, role, email_verified)
         VALUES ($1, $2, $3, 'owner', TRUE)`,
        [o.email, o.password_hash, o.display_name],
      );
      await client.query(
        `INSERT INTO sections (title, description, position)
         VALUES ('Загальне обговорення', 'Перший розділ вашого форуму', 0)`,
      );
    });
    const { rows } = await pool.query<TenantRow>(
      `UPDATE public.tenants SET status = 'active', provisioned_at = now()
        WHERE id = $1 RETURNING ${TENANT_COLUMNS}`,
      [id],
    );
    const durationMs = Math.round(performance.now() - started);
    console.log(`Provisioned ${input.subdomain} (${schema}) in ${durationMs} ms`);
    return { forum: toForum(rows[0]!), durationMs };
  } catch (err) {
    console.error(`Provisioning failed for ${input.subdomain}`, err);
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await pool
      .query(`UPDATE public.tenants SET status = 'failed', provision_error = $2 WHERE id = $1`, [
        id,
        err instanceof Error ? err.message.slice(0, 500) : 'unknown',
      ])
      .catch(() => undefined);
    throw new HttpError(500, 'provisioning_failed');
  }
}

// ---------- Platform admin ----------

export interface AdminForum extends Forum {
  ownerEmail: string;
  provisionError: string | null;
}

export async function listAllForums(): Promise<AdminForum[]> {
  const { rows } = await pool.query<TenantRow & { owner_email: string; provision_error: string | null }>(
    `SELECT t.id, t.name, t.subdomain, t.plan_code, t.status, t.created_at, t.provisioned_at,
            t.provision_error, u.email AS owner_email
       FROM public.tenants t JOIN public.platform_users u ON u.id = t.owner_id
      ORDER BY t.created_at DESC`,
  );
  return rows.map((r) => ({ ...toForum(r), ownerEmail: r.owner_email, provisionError: r.provision_error }));
}

/** Blocks or unblocks a forum. Only active <-> blocked transitions are allowed. */
export async function setForumBlocked(id: string, blocked: boolean): Promise<Forum> {
  const { rows } = await pool.query<TenantRow>(
    `UPDATE public.tenants SET status = $2
      WHERE id = $1 AND status = $3 RETURNING ${TENANT_COLUMNS}`,
    [id, blocked ? 'blocked' : 'active', blocked ? 'active' : 'blocked'],
  );
  if (!rows[0]) throw new HttpError(409, 'invalid_status_transition');
  return toForum(rows[0]);
}
