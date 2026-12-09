import { Router } from 'express';
import { z } from 'zod';
import { requireForumRole } from '../middleware/auth.js';
import * as posts from '../services/posts.js';

/**
 * Posts: /api/posts/* on a forum host (demo.localhost).
 * Mounted behind `requireTenant` + `loadMember`.
 */

const ListQuery = z.object({
  topicId: z.string().uuid(),
  // Query values are strings: coerce "2" -> 2; missing -> page 1.
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const Body = z.string().trim().min(1).max(20_000);

const CreatePostBody = z.object({
  topicId: z.string().uuid(),
  body: Body,
  quoteOf: z.string().uuid().optional(),
});

const UpdatePostBody = z.object({ body: Body });

export function createPostsRouter() {
  const router = Router();

  // GET /api/posts?topicId=...&page=2 — public
  router.get('/', async (req, res) => {
    const { topicId, page } = ListQuery.parse(req.query);
    res.json(await posts.listPosts(req.tenant!.schemaName, topicId, page));
  });

  router.post('/', requireForumRole('member'), async (req, res) => {
    const body = CreatePostBody.parse(req.body);
    res.status(201).json({ post: await posts.createPost(req.tenant!.schemaName, req.member!, body) });
  });

  router.patch('/:id', requireForumRole('member'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const { body } = UpdatePostBody.parse(req.body);
    res.json({ post: await posts.updatePost(req.tenant!.schemaName, req.member!, id, body) });
  });

  router.delete('/:id', requireForumRole('member'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    await posts.deletePost(req.tenant!.schemaName, req.member!, id);
    res.status(204).end();
  });

  return router;
}
