import { pool } from '../db/pool.js';
import { withTenant } from '../db/tenant.js';
import { HttpError } from '../middleware/error.js';

/**
 * Forum analytics for its owner (ТЗ п. 4.1.1.1): totals, daily activity for a period,
 * the busiest sections and members. Read from the forum's own schema.
 */

export interface ForumStats {
  forum: { id: string; name: string; subdomain: string };
  days: number;
  totals: {
    members: number;
    topics: number;
    posts: number;
    openReports: number;
    bannedMembers: number;
  };
  /** One entry per calendar day of the period, oldest first, zeros included. */
  activity: { date: string; posts: number; members: number }[];
  topSections: { id: string; title: string; posts: number }[];
  topMembers: { id: string; displayName: string; posts: number }[];
}

/**
 * Stats of one forum for the last `days` days. Only the forum's owner (or a platform
 * admin) may see them; anyone else gets 404, so forum ids of other owners don't leak.
 */
export async function forumStats(
  user: { sub: string; role: string },
  forumId: string,
  days: number,
): Promise<ForumStats> {
  const { rows } = await pool.query<{ id: string; name: string; subdomain: string; schema_name: string }>(
    `SELECT id, name, subdomain, schema_name
       FROM public.tenants
      WHERE id = $1 AND status IN ('active', 'blocked') AND (owner_id = $2 OR $3 = 'platform_admin')`,
    [forumId, user.sub, user.role],
  );
  const forum = rows[0];
  if (!forum) throw new HttpError(404, 'forum_not_found');
  return tenantStats(forum, days);
}

/**
 * The same stats seen from inside the forum (demo.localhost), for its admins and owner.
 * The tenant is already resolved from the Host header, so there is nothing to look up.
 */
export async function forumStatsForTenant(
  tenant: { id: string; subdomain: string; schemaName: string },
  days: number,
): Promise<ForumStats> {
  const { rows } = await pool.query<{ name: string }>('SELECT name FROM public.tenants WHERE id = $1', [tenant.id]);
  return tenantStats(
    { id: tenant.id, name: rows[0]?.name ?? tenant.subdomain, subdomain: tenant.subdomain, schema_name: tenant.schemaName },
    days,
  );
}

/** Totals, daily activity and top lists, read from the forum's own schema. */
async function tenantStats(
  forum: { id: string; name: string; subdomain: string; schema_name: string },
  days: number,
): Promise<ForumStats> {
  return withTenant(forum.schema_name, async (client) => {
    const totals = await client.query<ForumStats['totals']>(
      `SELECT (SELECT count(*)::int FROM members) AS members,
              (SELECT count(*)::int FROM topics) AS topics,
              (SELECT count(*)::int FROM posts WHERE status = 'published') AS posts,
              (SELECT count(*)::int FROM reports WHERE status = 'open') AS "openReports",
              (SELECT count(*)::int FROM members
                WHERE banned_until IS NOT NULL AND banned_until > now()) AS "bannedMembers"`,
    );

    // generate_series gives every day of the period, so days without activity show as 0.
    const activity = await client.query<{ date: string; posts: number; members: number }>(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              (SELECT count(*)::int FROM posts p
                WHERE p.status = 'published' AND p.created_at >= d.day AND p.created_at < d.day + interval '1 day') AS posts,
              (SELECT count(*)::int FROM members m
                WHERE m.created_at >= d.day AND m.created_at < d.day + interval '1 day') AS members
         FROM generate_series((current_date - ($1::int - 1))::timestamptz, current_date::timestamptz,
                              interval '1 day') AS d(day)
        ORDER BY d.day`,
      [days],
    );

    const topSections = await client.query<{ id: string; title: string; posts: number }>(
      `SELECT s.id, s.title, count(p.id)::int AS posts
         FROM sections s
         JOIN topics t ON t.section_id = s.id
         JOIN posts p ON p.topic_id = t.id
        WHERE p.status = 'published' AND p.created_at >= current_date - ($1::int - 1)
        GROUP BY s.id, s.title
        ORDER BY posts DESC, s.title
        LIMIT 5`,
      [days],
    );

    const topMembers = await client.query<{ id: string; display_name: string; posts: number }>(
      `SELECT m.id, m.display_name, count(p.id)::int AS posts
         FROM members m
         JOIN posts p ON p.author_id = m.id
        WHERE p.status = 'published' AND p.created_at >= current_date - ($1::int - 1)
        GROUP BY m.id, m.display_name
        ORDER BY posts DESC, m.display_name
        LIMIT 5`,
      [days],
    );

    return {
      forum: { id: forum.id, name: forum.name, subdomain: forum.subdomain },
      days,
      totals: totals.rows[0]!,
      activity: activity.rows,
      topSections: topSections.rows,
      topMembers: topMembers.rows.map((r) => ({ id: r.id, displayName: r.display_name, posts: r.posts })),
    };
  });
}

/** A forum as the public catalog lists it. */
export interface CatalogForum {
  name: string;
  subdomain: string;
  createdAt: string;
}

/** Active forums of the whole platform, newest first: shows that every forum is a site of its own. */
export async function listCatalog(): Promise<CatalogForum[]> {
  const { rows } = await pool.query<{ name: string; subdomain: string; created_at: Date }>(
    `SELECT name, subdomain, created_at
       FROM public.tenants
      WHERE status = 'active'
      ORDER BY created_at DESC
      LIMIT 200`,
  );
  return rows.map((r) => ({ name: r.name, subdomain: r.subdomain, createdAt: r.created_at.toISOString() }));
}
