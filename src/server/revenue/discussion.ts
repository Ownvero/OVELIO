import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { DiscussionPost } from '@/contracts/orders';
import { AppError } from '../config';
import { db, transaction, type Sql } from '../db';
import { audit } from '../events';
import { readBody } from '../http';
import { page } from '../routes/shared';
import { route } from '../crm/record-route';
import { escapeHtml as e } from '../sites/render';
import { uuid } from './shared';

type Post = {
  id: string; parent_id: string | null; mine: boolean; alias: string; bio: string; body: string; moderated_at: Date;
};

function form(order: string, position: number, profile?: Pick<Post, 'alias' | 'bio'>, parent?: string) {
  return `<form method="post">
    <input type="hidden" name="order" value="${order}"><input type="hidden" name="position" value="${position}"><input type="hidden" name="action" value="post">
    <input type="hidden" name="request" value="${randomUUID()}">
    ${parent ? `<input type="hidden" name="parent" value="${parent}">` : ''}
    <label>Display name<input type="text" name="alias" required maxlength="60" value="${e(profile?.alias || '')}"></label>
    <label>About you (optional)<input type="text" name="bio" maxlength="140" value="${e(profile?.bio || '')}"></label>
    <label>${parent ? 'Your reply' : 'Start a discussion'}<textarea name="body" maxlength="1000" required></textarea></label>
    <p class="fine">An administrator reviews posts before other course members see them. Your name and profile appear with your post. Keep personal details private.</p>
    <button>Submit for review</button></form>`;
}

function message(row: Post) {
  return `<strong>${e(row.alias)}</strong>${row.mine ? ' · You' : ''}
    <div class="fine">${e(row.bio)} · ${new Date(row.moderated_at).toUTCString()}</div><p>${e(row.body)}</p>`;
}

export async function discussion(client: Sql, member: string, order: string, course: string, position: number) {
  const posts = (await client.query<Post>(`WITH threads AS (
      SELECT id FROM rev_posts WHERE status = 'published' AND course_id = $2 AND parent_id IS NULL
      ORDER BY moderated_at DESC, id LIMIT 20
    ) SELECT p.id, p.parent_id, p.member_id = $1 AS mine, p.alias, p.bio, p.body, p.moderated_at
      FROM rev_posts p JOIN threads t ON t.id = coalesce(p.parent_id,p.id)
      WHERE p.status = 'published' AND p.course_id = $2 AND EXISTS
        (SELECT 1 FROM rev_order_item_access WHERE member_id = $1 AND course_id = $2 AND status IN ('Active','Trial'))
      ORDER BY p.parent_id NULLS FIRST, p.moderated_at DESC, p.id LIMIT 200`, [member, course])).rows;
  const profile = (await client.query<Pick<Post, 'alias' | 'bio'>>(`SELECT alias, bio FROM rev_posts
    WHERE member_id = $1 AND course_id = $2 ORDER BY created_at DESC LIMIT 1`, [member, course])).rows[0];
  const pending = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM rev_posts
    WHERE member_id = $1 AND course_id = $2 AND status = 'pending'`, [member, course])).rows[0].n;
  let replies = 0;
  const threads = posts.filter(post => !post.parent_id).map(post => {
    const children = posts.filter(p => p.parent_id === post.id).reverse();
    if (post.mine) replies += children.filter(child => !child.mine).length;
    return `<article>${message(post)}
      ${children.map(reply => `<blockquote>${message(reply)}</blockquote>`).join('')}
      <details><summary>Reply to ${e(post.alias)}</summary>${form(order, position, profile, post.id)}</details></article>`;
  });
  return `<details id="discussion-${order}-${position}"><summary>Course discussion${pending ? ` · ${pending} awaiting review` : ''}${replies ? ` · ${replies} replies to you` : ''}</summary>
    <p class="fine">Latest 20 discussions and up to 200 contributions.</p>
    ${threads.join('')}${form(order, position, profile)}</details>`;
}

const input = z.object({
  alias: z.string().trim().min(1).max(60), bio: z.string().trim().max(140).default(''), body: z.string().trim().min(1).max(1000),
  parent: uuid.optional(), request: uuid,
});

// Called only after the session, order and current course entitlement have been locked and checked.
export async function addPost(client: Sql, member: string, course: string, form: Record<string, string>) {
  const data = input.parse(form);
  if (data.parent && !(await client.query(`SELECT id FROM rev_posts WHERE id = $1 AND status = 'published'
      AND course_id = $2 AND parent_id IS NULL FOR SHARE`, [data.parent, course])).rows.length) return false;
  await client.query(`INSERT INTO rev_posts (member_id,course_id,parent_id,request_id,alias,bio,body)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (member_id,request_id) DO NOTHING`,
  [member, course, data.parent ?? null, data.request, data.alias, data.bio, data.body]);
  return true;
}

export const discussionEndpoints = [
  route('GET', /^revenue\/discussion$/, async ({ query }) => {
    const status = z.enum(['pending','published']).parse(query.get('status') || 'pending');
    const items = (await db.query<DiscussionPost>(`SELECT p.id, p.alias, p.bio, p.body, p.created_at AS "createdAt",
      m.email, c.title AS course, parent.body AS parent
      FROM rev_posts p JOIN rev_members m ON m.id = p.member_id JOIN rev_courses c ON c.id = p.course_id
      LEFT JOIN rev_posts parent ON parent.id = p.parent_id WHERE p.status = $1
      ORDER BY p.created_at, p.id LIMIT 25 OFFSET $2`, [status, (page(query) - 1) * 25])).rows;
    const total = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM rev_posts WHERE status = $1', [status])).rows[0].n;
    return { items, total };
  }, 'admin'),
  route('POST', /^revenue\/discussion\/([0-9a-f-]{36})$/, async ({ params, request, user }) => {
    const id = uuid.parse(params[0]);
    const { decision } = await readBody(request, z.object({ decision: z.enum(['publish','hide']) }));
    return transaction(async client => {
      const actor = await client.query("SELECT id FROM users WHERE id = $1 AND role = 'admin' AND disabled_at IS NULL FOR SHARE", [user.id]);
      if (!actor.rows.length) throw new AppError(403, 'Only active administrators can moderate posts.');
      const updated = await client.query(`UPDATE rev_posts p SET status = $2, moderated_by = $3, moderated_at = now()
        WHERE id = $1 AND (($2 = 'hidden' AND status <> 'hidden') OR ($2 = 'published' AND status = 'pending'
          AND (parent_id IS NULL OR EXISTS (SELECT 1 FROM rev_posts t WHERE t.id = p.parent_id AND t.status = 'published'))
          AND EXISTS (SELECT 1 FROM rev_order_item_access a WHERE a.member_id = p.member_id AND a.course_id = p.course_id AND a.status IN ('Active','Trial'))))
        RETURNING id`, [id, decision === 'publish' ? 'published' : 'hidden', user.id]);
      if (!updated.rows.length) throw new AppError(409, 'The post, parent discussion or membership changed. Refresh and review it again.');
      if (decision === 'hide') await client.query(`UPDATE rev_posts SET status = 'hidden', moderated_by = $2, moderated_at = now()
        WHERE parent_id = $1 AND status <> 'hidden'`, [id, user.id]);
      await audit(user.id, 'discussion.' + decision, 'post', id, '', client);
      return { ok: true };
    });
  }, 'admin'),
];
