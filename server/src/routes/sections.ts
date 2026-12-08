import { Router } from 'express';
import * as sections from '../services/sections.js';
import { z } from 'zod';
import { requireForumRole } from '../middleware/auth.js';

/**
 * Forum sections: /api/sections/* on a forum host (demo.localhost).
 * Mounted behind `requireTenant`, so `req.tenant` is always set here.
 */

const CreateSectionBody = z.object({
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional(),
  parentId: z.string().uuid().optional(),
  visibility: z.enum(['public', 'members', 'staff']).default('public'),
});

const UpdateSectionBody = z.object({
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).nullable(),
  parentId: z.string().uuid().nullable(),
  visibility: z.enum(['public', 'members', 'staff']),
  position: z.number().int().min(0),
}).partial();

export function createSectionsRouter() {
  const router = Router();

  // GET /api/sections — public list, no sign-in needed
  router.get('/', async (req, res) => {
    res.json({ sections: await sections.listSections(req.tenant!.schemaName) });
  });

  router.get('/:id', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    res.json({ section: await sections.getSection(req.tenant!.schemaName, id) });
  });

  router.post('/', requireForumRole('admin'), async (req, res) => {
    const body = CreateSectionBody.parse(req.body);
    const section = await sections.createSection(req.tenant!.schemaName, body);
    res.status(201).json({ section });
  });

  router.patch('/:id', requireForumRole('admin'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const body = UpdateSectionBody.parse(req.body);
    res.json({ section: await sections.updateSection(req.tenant!.schemaName, id, body) });
  });

  router.delete('/:id', requireForumRole('admin'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    await sections.deleteSection(req.tenant!.schemaName, id);
    res.status(204).end();
  });

  return router;
}
