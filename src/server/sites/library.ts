// O3D-25..26: page and form results share a stable window and one snapshot for its exact count.
import { z } from 'zod';
import type { Page } from '@/contracts';
import { db } from '../db';

export type LibraryFilter = { q?: string; status?: string; sort?: string; page?: number; limit?: number };

export function libraryFilter(query: URLSearchParams, kind: 'pages' | 'forms'): LibraryFilter {
  const status = query.get('status') || 'all';
  const sort = query.get('sort') || 'updated';
  return {
    status: kind === 'pages'
      ? z.enum(['all', 'draft', 'published', 'archived', 'changes']).parse(status)
      : z.enum(['all', 'draft', 'published', 'archived']).parse(status),
    sort: kind === 'pages'
      ? z.enum(['updated', 'name', 'views', 'conversions', 'rate']).parse(sort)
      : z.enum(['updated', 'name', 'submissions', 'latest']).parse(sort),
    q: z.string().trim().max(500).parse(query.get('q') ?? ''),
    page: z.coerce.number().int().min(1).max(2147483647).parse(query.get('page') ?? 1),
    // Pickers and existing consumers without pagination keep receiving up to 500 items.
    limit: z.coerce.number().int().min(1).max(500).parse(query.get('limit') ?? 500),
  };
}

type LibrarySql = {
  matches: string;
  measures: string;
  metricOrder: string | null;
  details: string;
  joins: string;
};

/**
 * Callers supply only fixed SQL fragments. Search, status and page bounds are always parameters.
 * Ordinary browsing limits narrow IDs before measuring events or submissions. Ranking by a metric
 * measures every matching ID first. In both cases only the returned IDs need their display fields.
 */
export async function libraryRows<T extends { id: string }>(filter: LibraryFilter, sql: LibrarySql): Promise<Page<T>> {
  const limit = filter.limit ?? 500;
  const order = (sql.metricOrder ?? (filter.sort === 'name' ? 'name_key, ' : '')) + 'edited_at DESC';
  const window = `ORDER BY ${order}, id LIMIT $3 OFFSET (SELECT (page - 1) * $3 FROM bounds)`;
  const { rows } = await db.query<T & { page: string; total: string }>(
    `WITH matches AS (${sql.matches}),
     bounds AS (
       SELECT count(*) AS total, least($4::bigint, greatest(1, (count(*) + $3::bigint - 1) / $3)) AS page
       FROM matches
     ),
     selected AS (SELECT * FROM matches ${sql.metricOrder ? '' : window}),
     measured AS (
       SELECT selected.*, stats.* FROM selected CROSS JOIN LATERAL (${sql.measures}) stats
     ),
     ranked AS (SELECT * FROM measured ${sql.metricOrder ? window : ''})
     SELECT ranked.*, bounds.*, ${sql.details}
     FROM bounds LEFT JOIN ranked ON true ${sql.joins}
     ORDER BY ${order}, ranked.id`,
    [filter.status && filter.status !== 'all' ? filter.status : null, filter.q?.trim() || null, limit, filter.page ?? 1],
  );
  // The left join returns bounds even when nothing matched, including after an archive or delete.
  return { items: rows.filter(row => row.id != null), total: Number(rows[0].total), page: Number(rows[0].page), limit };
}
