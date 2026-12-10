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

/**
 * What makes a post a search hit: it is published, its section is public, and its
 * tsvector matches the query (`@@` uses the GIN index on `search_tsv`). `$1` is the query text.
 */
const MATCH_CONDITIONS = `
  p.status = 'published'
  AND s.visibility = 'public'
  AND p.search_tsv @@ websearch_to_tsquery('simple', $1)`;

const HEADLINE_OPTIONS = `'StartSel=${MATCH_START}, StopSel=${MATCH_END}, HighlightAll=true'`;

/**
 * Searches the forum: matching sections and topics (first page only) and a page of
 * published posts in public sections, each list best match first.
 * `query` uses web-search syntax: words, "an exact phrase", or, -excluded.
 */
export async function searchForum(schema: string, query: string, page: number): Promise<SearchPage> {
  return withTenant(schema, async (client) => {
    let sections: SectionHit[] = [];
    let topics: TopicHit[] = [];
    if (page === 1) {
      const sectionRows = await client.query<{ id: string; title: string; description: string | null }>(
        `SELECT s.id, ts_headline('simple', s.title, websearch_to_tsquery('simple', $1), ${HEADLINE_OPTIONS}) AS title,
                s.description
           FROM sections s
          WHERE s.visibility = 'public' AND s.search_tsv @@ websearch_to_tsquery('simple', $1)
          ORDER BY ts_rank(s.search_tsv, websearch_to_tsquery('simple', $1)) DESC, s.position
          LIMIT $2`,
        [query, SEARCH_TITLES_LIMIT],
      );
      sections = sectionRows.rows;

      const topicRows = await client.query<{
        id: string; title: string; section_id: string; section_title: string; post_count: number;
      }>(
        `SELECT t.id, ts_headline('simple', t.title, websearch_to_tsquery('simple', $1), ${HEADLINE_OPTIONS}) AS title,
                s.id AS section_id, s.title AS section_title,
                (SELECT count(*)::int FROM posts p WHERE p.topic_id = t.id AND p.status = 'published') AS post_count
           FROM topics t
           JOIN sections s ON s.id = t.section_id
          WHERE s.visibility = 'public' AND t.search_tsv @@ websearch_to_tsquery('simple', $1)
          ORDER BY ts_rank(t.search_tsv, websearch_to_tsquery('simple', $1)) DESC, t.created_at DESC
          LIMIT $2`,
        [query, SEARCH_TITLES_LIMIT],
      );
      topics = topicRows.rows.map((r) => ({
        id: r.id,
        title: r.title,
        section: { id: r.section_id, title: r.section_title },
        postCount: r.post_count,
      }));
    }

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

    return { sections, topics, hits: rows.map(toHit), page, pageSize: SEARCH_PAGE_SIZE, total };
  });
}
