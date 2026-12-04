import { keyof } from 'zod/v4';
import { withTenant } from '../db/tenant.js';
import { HttpError } from '../middleware/error.js';
/**
 * Forum sections (ТЗ п. 4.1.3): a tree of categories that hold topics.
 * Every query runs inside `withTenant`, so table names resolve to the
 * current forum's schema and can never reach another forum's data.
 */

export type SectionVisibility = 'public' | 'members' | 'staff';

/** Section as returned by the API (camelCase, ISO dates). */
export interface Section {
  id: string;
  parentId: string | null;
  title: string;
  description: string | null;
  position: number;
  visibility: SectionVisibility;
  createdAt: string;
}

export interface CreateSectionInput {
  title: string;
  description?: string | undefined;
  parentId?: string | undefined;
  visibility: SectionVisibility;
}

export interface UpdateSectionInput {
  title?: string | undefined;
  description?: string | null | undefined;
  parentId?: string | null | undefined;
  visibility?: SectionVisibility | undefined;
  position?: number | undefined;
}

/** Row exactly as PostgreSQL returns it (snake_case, Date objects). */
interface SectionRow {
  id: string;
  parent_id: string | null;
  title: string;
  description: string | null;
  position: number;
  visibility: SectionVisibility;
  created_at: Date;
}

const SECTION_COLUMNS = 'id, parent_id, title, description, position, visibility, created_at';

const UPDATE_SECTION_COLUMNS: Record<keyof UpdateSectionInput, string> = {
  title: 'title',
  description: 'description',
  parentId: 'parent_id',
  visibility: 'visibility',
  position: 'position',
};

function toSection(r: SectionRow): Section {
  return {
    id: r.id,
    parentId: r.parent_id,
    title: r.title,
    description: r.description,
    position: r.position,
    visibility: r.visibility,
    createdAt: r.created_at.toISOString(),
  };
}

/**
 * Lists the forum's sections in display order.
 * For now only `public` sections are returned: member sign-in (step 3.1) will
 * add `members` / `staff` sections depending on the visitor's role.
 */
export async function listSections(schema: string): Promise<Section[]> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<SectionRow>(
      `SELECT ${SECTION_COLUMNS}
         FROM sections
        WHERE visibility = 'public'
        ORDER BY position, created_at`,
    );
    return rows.map(toSection);
  });
}

export async function getSection(schema: string, id: string): Promise<Section> {
  return withTenant(schema, async (client) => {
    const { rows } = await client.query<SectionRow>(
      `SELECT ${SECTION_COLUMNS}
         FROM sections
        WHERE id = $1 AND visibility = 'public'`,
      [id],
    );
    const row = rows[0];
    if (!row) throw new HttpError(404, 'section_not_found');
    return toSection(row);
  });
}

export async function createSection(schema: string, input: CreateSectionInput): Promise<Section> {
  return withTenant(schema, async (client) => {
    const parentId = input.parentId ?? null;

    if (parentId) {
      const parent = await client.query('SELECT 1 FROM sections WHERE id = $1', [parentId]);
      if (!parent.rowCount) throw new HttpError(400, 'parent_not_found');
    }

    const { rows } = await client.query<SectionRow>(
      `INSERT INTO sections (parent_id, title, description, visibility, position)
       VALUES ($1, $2, $3, $4,
       (SELECT COALESCE(MAX(position), -1) +1
       FROM sections WHERE parent_id IS NOT DISTINCT FROM $1))
       RETURNING ${SECTION_COLUMNS}`,
      [parentId, input.title, input.description ?? null, input.visibility],
    );
    return toSection(rows[0]!);
  });
}

export async function updateSection(schema: string, id: string, input: UpdateSectionInput): Promise<Section> {
  return withTenant(schema, async (client) => {
    if (input.parentId) {
      if (input.parentId === id) {
        throw new HttpError(400, 'parent_is_self');
      }
      const parent = await client.query('SELECT 1 FROM sections WHERE id = $1', [input.parentId]);
      if (!parent.rowCount) throw new HttpError(400, 'parent_not_found');
    }

    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [field, column] of Object.entries(UPDATE_SECTION_COLUMNS)) {
      const value = input[field as keyof UpdateSectionInput];
      if (value === undefined) continue;
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    }
    if (sets.length === 0) throw new HttpError(400, 'nothing_to_update');

    values.push(id);
    const { rows } = await client.query<SectionRow>(
      `UPDATE sections SET ${sets.join(', ')} WHERE id = $${values.length}
       RETURNING ${SECTION_COLUMNS}`,
      values,
    );
    const row = rows[0];
    if (!row) throw new HttpError(404, 'section_not_found');
    return toSection(row);
  });
}

export async function deleteSection(schema: string, id: string): Promise<void> {
  return withTenant(schema, async (client) => {
        const { rows } = await client.query<{ topics: number; children: number }>(
      `SELECT (SELECT COUNT(*) FROM topics WHERE section_id = $1):: int AS topics,
       (SELECT COUNT(*) FROM sections WHERE parent_id = $1):: int AS children
       FROM sections s
       WHERE s.id = $1`,
      [id],
    );
    const info = rows[0];
    if(!info) throw new HttpError(404, 'section_not_found');
    if(info.topics > 0) throw new HttpError(409, 'section_not_empty');
    if (info.children > 0) throw new HttpError(409, 'section_has_children');

    await client.query(
      `DELETE FROM sections WHERE id = $1`,
      [id],
    );

  });
}
