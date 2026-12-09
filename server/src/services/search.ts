import { withTenant } from '../db/tenant.js';

/**
 * Full-text search over posts (ТЗ п. 4.1.5).
 * `posts.search_tsv` is a generated tsvector column with a GIN index (migration 001),
 * so PostgreSQL finds matching posts without reading every row.
 */

export const SEARCH_PAGE_SIZE = 20;

/** Matched words in `snippet` are wrapped in these markers; the client turns them into <mark>. */
export const MATCH_START = '⟦';
export const MATCH_END = '⟧';

export interface SearchHit {
  postId: string;
  topic: { id: string; title: string };
  author: { id: string; displayName: string };
  /** A short piece of the post around the matches, e.g. "…як ⟦налаштувати⟧ форум…". */
  snippet: string;
  createdAt: string;
}

export interface SearchPage {
  hits: SearchHit[];
  page: number;
  pageSize: number;
  total: number;
}

interface HitRow {
  post_id: string;
  topic_id: string;
  topic_title: string;
  author_id: string;
  author_name: string;
  snippet: string;
  created_at: Date;
}

function toHit(r: HitRow): SearchHit {
  return {
    postId: r.post_id,
    topic: { id: r.topic_id, title: r.topic_title },
    author: { id: r.author_id, displayName: r.author_name },
    snippet: r.snippet,
    createdAt: r.created_at.toISOString(),
  };
}

/**
 * What makes a post a search hit: it is published, its section is public, and its
 * tsvector matches the query (`@@` uses the GIN index on `search_tsv`). `$1` is the query text.
 */
const MATCH_CONDITIONS = `
  p.status = 'published'
  AND s.visibility = 'public'
  AND p.search_tsv @@ websearch_to_tsquery('simple', $1)`;

/**
 * Published posts in public sections that match `query`, best matches first.
 * `query` uses web-search syntax: words, "an exact phrase", or, -excluded.
 */
export async function searchPosts(schema: string, query: string, page: number): Promise<SearchPage> {
  return withTenant(schema, async (client) => {
    // All matches, for the page links. Same three conditions as the page query below.
    const { rows: countRows } = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM posts p
         JOIN topics t ON t.id = p.topic_id
         JOIN sections s ON s.id = t.section_id
        WHERE ${MATCH_CONDITIONS}`,
      [query],
    );
    const total = countRows[0]!.total;

    // One page of matches, best first; equally ranked posts — newest first.
    const { rows } = await client.query<HitRow>(
      `SELECT p.id AS post_id, t.id AS topic_id, t.title AS topic_title,
              p.author_id, m.display_name AS author_name, p.created_at,
              ts_headline('simple', p.body, websearch_to_tsquery('simple', $1),
                          'StartSel=${MATCH_START}, StopSel=${MATCH_END}, MaxWords=30, MinWords=10') AS snippet
         FROM posts p
         JOIN topics t ON t.id = p.topic_id
         JOIN sections s ON s.id = t.section_id
         JOIN members m ON m.id = p.author_id
        WHERE ${MATCH_CONDITIONS}
        ORDER BY ts_rank(p.search_tsv, websearch_to_tsquery('simple', $1)) DESC, p.created_at DESC
        LIMIT $2 OFFSET $3`,
      [query, SEARCH_PAGE_SIZE, (page - 1) * SEARCH_PAGE_SIZE],
    );

    return { hits: rows.map(toHit), page, pageSize: SEARCH_PAGE_SIZE, total };
  });
}
