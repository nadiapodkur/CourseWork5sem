import { Router } from 'express';
import { z } from 'zod';
import { requireForumRole } from '../middleware/auth.js';
import * as stats from '../services/stats.js';

/**
 * Forum stats seen from inside the forum: GET /api/stats?days=30 on a forum host.
 * Admins and the owner only, like the audit log next to it (ТЗ п. 4.1.1.1).
 */

const StatsQuery = z.object({
  days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d), 'days_7_30_90').default(30),
});

export function createForumStatsRouter() {
  const router = Router();

  router.get('/', requireForumRole('admin'), async (req, res) => {
    const { days } = StatsQuery.parse(req.query);
    res.json(await stats.forumStatsForTenant(req.tenant!, days));
  });

  return router;
}
