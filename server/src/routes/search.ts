import { Router } from 'express';
import { z } from 'zod';
import * as search from '../services/search.js';

/**
 * Full-text search: GET /api/search?q=...&author=...&page=2 on a forum host. Public.
 * Either the text, the author, or both must be given.
 */

const SearchQuery = z
  .object({
    // An empty field in the form arrives as "" -- treat it as "not given".
    q: z.string().trim().max(200).transform((v) => v || undefined).optional(),
    author: z.string().trim().max(60).transform((v) => v || undefined).optional(),
    page: z.coerce.number().int().min(1).max(500).default(1),
  })
  .refine((v) => (v.q !== undefined && v.q.length >= 2) || (v.author !== undefined && v.author.length >= 2), {
    message: 'query_or_author_required',
  });

export function createSearchRouter() {
  const router = Router();

  router.get('/', async (req, res) => {
    const { q, author, page } = SearchQuery.parse(req.query);
    res.json(await search.searchForum(req.tenant!.schemaName, { query: q, author }, page));
  });

  return router;
}
