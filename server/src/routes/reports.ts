import { Router } from 'express';
import { z } from 'zod';
import { requireForumRole } from '../middleware/auth.js';
import * as reports from '../services/reports.js';

/** Reports: /api/reports/* on a forum host. Filing is for members, the queue for moderators. */

const CreateReportBody = z.object({
  postId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
});

const ListQuery = z.object({
  status: z.enum(['open', 'resolved', 'dismissed']).default('open'),
});

const ResolveBody = z.object({
  action: z.enum(['dismiss', 'delete_post']),
});

export function createReportsRouter() {
  const router = Router();

  router.post('/', requireForumRole('member'), async (req, res) => {
    const body = CreateReportBody.parse(req.body);
    res.status(201).json(await reports.createReport(req.tenant!.schemaName, req.member!, body));
  });

  router.get('/', requireForumRole('moderator'), async (req, res) => {
    const { status } = ListQuery.parse(req.query);
    res.json({ reports: await reports.listReports(req.tenant!.schemaName, status) });
  });

  router.post('/:id/resolve', requireForumRole('moderator'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const { action } = ResolveBody.parse(req.body);
    await reports.resolveReport(req.tenant!.schemaName, req.member!, id, action);
    res.status(204).end();
  });

  return router;
}
