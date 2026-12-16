import { Router } from 'express';
import { z } from 'zod';
import { requireForumRole } from '../middleware/auth.js';
import * as audit from '../services/audit.js';

/** Audit log: GET /api/audit?page=2 on a forum host. Admins and the owner only (ТЗ п. 4.1.4). */

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export function createAuditRouter() {
  const router = Router();

  router.get('/', requireForumRole('admin'), async (req, res) => {
    const { page } = ListQuery.parse(req.query);
    res.json(await audit.listAudit(req.tenant!.schemaName, page));
  });

  return router;
}
