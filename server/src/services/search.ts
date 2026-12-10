import { withTenant } from '../db/tenant.js';

/**
 * Full-text search over sections, topic titles and posts (ТЗ п. 4.1.5).
 * Each of the three tables has a generated `search_tsv` column with a GIN index
 * (migrations 001 and 003), so PostgreSQL finds matches without reading every row.
 */

export const SEARCH_PAGE_SIZE = 20;
/** Sections and topics are short lists shown above the posts, on the first page only. */
export const SEARCH_TITLES_LIMIT = 10;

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

/** A section whose title or description matches. */
export interface SectionHit {
  id: string;
  /** Title with matched words wrapped in the markers. */
  title: string;
  description: string | null;
}

/** A topic whose title matches. */
export interface TopicHit {
  id: string;
  /** Title with matched words wrapped in the markers. */
  title: string;
  section: { id: string; title: string };
  postCount: number;
}

export interface SearchPage {
  sections: SectionHit[];
  topics: TopicHit[];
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

export interface SearchInput {
  /** Web-search query: words, "an exact phrase", or, -excluded. */
  query?: string | undefined;
  /** Part of the author's display name, case-insensitive. */
  author?: string | undefined;
}

const HEADLINE_OPTIONS = `'StartSel=${MATCH_START}, StopSel=${MATCH_END}, HighlightAll=true'`;

/** `%`, `_` and `\\` are wildcards in ILIKE: escape them so a name is matched literally. */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/*
 * Every query below takes $1 = search text (or NULL) and $2 = author pattern (or NULL).
 * `$1::text IS NULL OR ...` switches a filter off when it wasn't given; node-postgres plans
 * each call with the real values, so PostgreSQL drops the unused branch and still uses the
 * GIN index on `search_tsv`.
 */
const POST_MATCH = `
  p.status = 'published'
  AND s.visibility = 'public'
  AND ($1::text IS NULL OR p.search_tsv @@ websearch_to_tsquery('simple', $1))
  AND ($2::text IS NULL OR m.display_name ILIKE $2)`;

/**
 * Searches the forum by text, by author, or both. Returns matching sections (text only, no
 * author filter) and topics on the first page, and a page of published posts in public
 * sections: best match first, or newest first when there is no text to rank by.
 */
export async function searchForum(schema: string, input: SearchInput, page: number): Promise<SearchPage> {
  const q = input.query ?? null;
  const author = input.author ? likePattern(input.author) : null;
  return withTenant(schema, async (client) => {
    let sections: SectionHit[] = [];
    let topics: TopicHit[] = [];
    if (page === 1) {
      if (q && !author) {
        const sectionRows = await client.query<{ id: string; title: string; description: string | null }>(
          `SELECT s.id, ts_headline('simple', s.title, websearch_to_tsquery('simple', $1), ${HEADLINE_OPTIONS}) AS title,
                  s.description
             FROM sections s
            WHERE s.visibility = 'public' AND s.search_tsv @@ websearch_to_tsquery('simple', $1)
            ORDER BY ts_rank(s.search_tsv, websearch_to_tsquery('simple', $1)) DESC, s.position
            LIMIT $2`,
          [q, SEARCH_TITLES_LIMIT],
        );
        sections = sectionRows.rows;
      }

      const topicRows = await client.query<{
        id: string; title: string; section_id: string; section_title: string; post_count: number;
      }>(
        `SELECT t.id,
                CASE WHEN $1::text IS NULL THEN t.title
                     ELSE ts_headline('simple', t.title, websearch_to_tsquery('simple', $1), ${HEADLINE_OPTIONS})
                END AS title,
                s.id AS section_id, s.title AS section_title,
                (SELECT count(*)::int FROM posts p WHERE p.topic_id = t.id AND p.status = 'published') AS post_count
           FROM topics t
           JOIN sections s ON s.id = t.section_id
           JOIN members m ON m.id = t.author_id
          WHERE s.visibility = 'public'
            AND ($1::text IS NULL OR t.search_tsv @@ websearch_to_tsquery('simple', $1))
            AND ($2::text IS NULL OR m.display_name ILIKE $2)
          ORDER BY CASE WHEN $1::text IS NULL THEN 0
                        ELSE ts_rank(t.search_tsv, websearch_to_tsquery('simple', $1)) END DESC,
                   t.created_at DESC
          LIMIT $3`,
        [q, author, SEARCH_TITLES_LIMIT],
      );
      topics = topicRows.rows.map((r) => ({
        id: r.id,
        title: r.title,
        section: { id: r.section_id, title: r.section_title },
        postCount: r.post_count,
      }));
    }

    // All matching posts, for the page links. Same conditions as the page query below.
    const { rows: countRows } = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM posts p
         JOIN topics t ON t.id = p.topic_id
         JOIN sections s ON s.id = t.section_id
         JOIN members m ON m.id = p.author_id
        WHERE ${POST_MATCH}`,
      [q, author],
    );
    const total = countRows[0]!.total;

    // One page of posts: best match first (newest first among equals, or when only the author is given).
    const { rows } = await client.query<HitRow>(
      `SELECT p.id AS post_id, t.id AS topic_id, t.title AS topic_title,
              p.author_id, m.display_name AS author_name, p.created_at,
              CASE WHEN $1::text IS NULL THEN left(p.body, 240)
                   ELSE ts_headline('simple', p.body, websearch_to_tsquery('simple', $1),
                                    'StartSel=${MATCH_START}, StopSel=${MATCH_END}, MaxWords=30, MinWords=10')
              END AS snippet
         FROM posts p
         JOIN topics t ON t.id = p.topic_id
         JOIN sections s ON s.id = t.section_id
         JOIN members m ON m.id = p.author_id
        WHERE ${POST_MATCH}
        ORDER BY CASE WHEN $1::text IS NULL THEN 0
                      ELSE ts_rank(p.search_tsv, websearch_to_tsquery('simple', $1)) END DESC,
                 p.created_at DESC
        LIMIT $3 OFFSET $4`,
      [q, author, SEARCH_PAGE_SIZE, (page - 1) * SEARCH_PAGE_SIZE],
    );

    return { sections, topics, hits: rows.map(toHit), page, pageSize: SEARCH_PAGE_SIZE, total };
  });
}
