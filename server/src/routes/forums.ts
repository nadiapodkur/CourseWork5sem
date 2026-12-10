import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as provisioning from '../services/provisioning.js';
import * as stats from '../services/stats.js';

const Subdomain = z.string().trim().toLowerCase().min(1).max(32);

const CreateForumBody = z.object({
  name: z.string().trim().min(2).max(80),
  subdomain: Subdomain,
  planCode: z.enum(['free', 'pro', 'business']).default('free'),
});

const StatsQuery = z.object({
  days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d), 'days_7_30_90').default(30),
});

/** Forum owner endpoints: /api/forums/* */
export function createForumsRouter() {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    res.json({ forums: await provisioning.listOwnerForums(req.user!.sub) });
  });

  router.get('/subdomain-availability', async (req, res) => {
    const subdomain = Subdomain.parse(req.query.subdomain);
    res.json(await provisioning.checkSubdomain(subdomain));
  });

  router.post('/', async (req, res) => {
    const body = CreateForumBody.parse(req.body);
    const result = await provisioning.createForum(req.user!.sub, body);
    res.status(201).json(result);
  });

  // GET /api/forums/:id/stats?days=30 — analytics for the forum's owner (ТЗ п. 4.1.1.1)
  router.get('/:id/stats', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const { days } = StatsQuery.parse(req.query);
    res.json(await stats.forumStats(req.user!, id, days));
  });

  return router;
}

/** Platform admin endpoints: /api/admin/* */
export function createAdminRouter() {
  const router = Router();
  router.use(requireAuth, requireRole('platform_admin'));

  router.get('/forums', async (_req, res) => {
    res.json({ forums: await provisioning.listAllForums() });
  });

  router.post('/forums/:id/block', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    res.json({ forum: await provisioning.setForumBlocked(id, true) });
  });

  router.post('/forums/:id/unblock', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    res.json({ forum: await provisioning.setForumBlocked(id, false) });
  });

  return router;
}

/** Public catalog of the platform's forums: /api/catalog (no sign-in, platform host only). */
export function createCatalogRouter() {
  const router = Router();
  router.get('/', async (_req, res) => {
    res.json({ forums: await stats.listCatalog() });
  });
  return router;
}
