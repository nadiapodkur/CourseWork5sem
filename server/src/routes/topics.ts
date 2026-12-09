import { Router } from 'express';
import { z } from 'zod';
import { requireForumRole } from '../middleware/auth.js';
import * as topics from '../services/topics.js';

/**
 * Forum topics: /api/topics/* on a forum host (demo.localhost).
 * Mounted behind `requireTenant` + `loadMember`.
 */

const ListQuery = z.object({
  sectionId: z.string().uuid(),
});

const CreateTopicBody = z.object({
  sectionId: z.string().uuid(),
  title: z.string().trim().min(3).max(150),
  body: z.string().trim().min(1).max(20_000),
});

const UpdateTopicBody = z.object({
  title: z.string().trim().min(3).max(150),
  pinned: z.boolean(),
  locked: z.boolean(),
}).partial();

export function createTopicsRouter() {
  const router = Router();

  // GET /api/topics?sectionId=... — public
  router.get('/', async (req, res) => {
    const { sectionId } = ListQuery.parse(req.query);
    res.json({ topics: await topics.listTopics(req.tenant!.schemaName, sectionId) });
  });

  router.get('/:id', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    res.json({ topic: await topics.getTopic(req.tenant!.schemaName, id) });
  });

  // Any signed-in member may start a topic; the author is taken from the token.
  router.post('/', requireForumRole('member'), async (req, res) => {
    const body = CreateTopicBody.parse(req.body);
    const topic = await topics.createTopic(req.tenant!.schemaName, req.member!.sub, body);
    res.status(201).json({ topic });
  });

  router.patch('/:id', requireForumRole('member'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const body = UpdateTopicBody.parse(req.body);
    res.json({ topic: await topics.updateTopic(req.tenant!.schemaName, req.member!, id, body) });
  });

  router.delete('/:id', requireForumRole('member'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    await topics.deleteTopic(req.tenant!.schemaName, req.member!, id);
    res.status(204).send();
  });

  return router;
}
