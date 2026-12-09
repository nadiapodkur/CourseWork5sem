import { Router } from 'express';
import { z } from 'zod';
import * as search from '../services/search.js';

/** Full-text search: GET /api/search?q=...&page=2 on a forum host. Public. */

const SearchQuery = z.object({
  q: z.string().trim().min(2).max(200),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

export function createSearchRouter() {
  const router = Router();

  router.get('/', async (req, res) => {
    const { q, page } = SearchQuery.parse(req.query);
    res.json(await search.searchPosts(req.tenant!.schemaName, q, page));
  });

  return router;
}
