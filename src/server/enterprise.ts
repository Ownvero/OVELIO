import { z } from 'zod';
import { AppError } from './config';
import { transaction, type Sql } from './db';
import { audit } from './events';
import { readBody } from './http';
import { route } from './routes/shared';
import type { Role } from '../contracts';

const input = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Cf}<>]+$/u) }),
  z.strictObject({ action: z.literal('assign'), department: z.uuid(), user: z.uuid(), delegateDays: z.number().int().min(0).max(30) }),
  z.strictObject({ action: z.literal('remove'), user: z.uuid() }),
]);

async function authority(sql: Sql, actor: string) {
  const caller = (await sql.query<{role: Role}>(
    'SELECT role FROM users WHERE id = $1 AND disabled_at IS NULL FOR SHARE', [actor])).rows[0];
  if (!caller) throw new AppError(403, 'Your account is unavailable.');
  const grant = caller.role === 'marketer' ? (await sql.query<{id: string}>(
    `SELECT m.department_id AS id FROM department_members m JOIN users issuer ON issuer.id = m.granted_by
     WHERE m.user_id = $1 AND m.delegate_until > now() AND issuer.role = 'admin'
       AND issuer.disabled_at IS NULL FOR SHARE OF m, issuer`, [actor])).rows[0] : undefined;
  return { admin: caller.role === 'admin', department: grant?.id ?? null };
}

export function governance(actor: string) {
  return transaction(async sql => {
    const rights = await authority(sql, actor);
    const people = (await sql.query<{id: string; name: string; role: Role; department: string | null; until: Date | null; sessions: number}>(
      `SELECT u.id, u.name, u.role, m.department_id AS department, m.delegate_until AS until,
        (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now()) AS sessions
       FROM users u LEFT JOIN department_members m ON m.user_id = u.id
       WHERE u.disabled_at IS NULL AND ($1 OR u.id = $2 OR (m.department_id = $3 AND u.role <> 'admin'))
       ORDER BY u.name,u.id`, [rights.admin, actor, rights.department])).rows;
    const departments = (await sql.query<{id: string; name: string}>(
      'SELECT id,name FROM departments WHERE $1 OR id = $2 ORDER BY name', [rights.admin, people.find(p => p.id === actor)?.department ?? null])).rows;
    const events = (await sql.query<{id: string; action: string; actor: string | null; at: Date; summary: string}>(
      `SELECT a.id, a.action, u.name AS actor, a.created_at AS at, a.summary
       FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.entity_type = 'department' AND ($1 OR a.actor_id = $2)
       ORDER BY a.created_at DESC, a.id DESC LIMIT 50`, [rights.admin, actor])).rows;
    return { ...rights, people, departments, events };
  });
}

export function changeDepartment(actor: string, data: unknown) {
  const change = input.parse(data);
  return transaction(async sql => {
    if (!(await authority(sql, actor)).admin) throw new AppError(403, 'You need administrator access.');
    if (change.action === 'create') {
      const entry = (await sql.query<{id: string}>('INSERT INTO departments(name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [change.name])).rows[0];
      if (!entry) throw new AppError(409, 'That department already exists.');
      await audit(actor, 'create', 'department', entry.id, change.name, sql);
      return entry;
    }
    const person = (await sql.query<{role: Role; name: string}>(
      'SELECT role, name FROM users WHERE id=$1 AND disabled_at IS NULL FOR UPDATE', [change.user])).rows[0];
    if (!person || person.role === 'admin') throw new AppError(409, 'Choose an active non-administrator.');
    if (change.action === 'remove') {
      const removed = (await sql.query<{id: string}>('DELETE FROM department_members WHERE user_id=$1 RETURNING department_id AS id', [change.user])).rows[0];
      if (!removed) throw new AppError(409, 'No current membership.');
      await audit(actor, 'remove', 'department', removed.id, person.name + ' · ' + change.user, sql);
      return removed;
    }
    if (change.delegateDays && person.role !== 'marketer') throw new AppError(400, 'Only a marketer can receive this delegation.');
    const assigned = await sql.query(
      `INSERT INTO department_members(user_id, department_id, delegate_until, granted_by)
       SELECT $1,id,CASE WHEN $3::int>0 THEN now()+make_interval(days=>$3) END,$4 FROM departments WHERE id=$2
       ON CONFLICT (user_id) DO UPDATE SET department_id=excluded.department_id,
       delegate_until=excluded.delegate_until, granted_by=excluded.granted_by RETURNING user_id`,
      [change.user, change.department, change.delegateDays, actor]);
    if (!assigned.rows.length) throw new AppError(404, 'Department not found.');
    await audit(actor, 'assign', 'department', change.department, person.name + ' · ' + change.user + ' · session authority for ' + change.delegateDays + ' days', sql);
    return { id: change.department };
  });
}

export function revokeSessions(actor: string, userId: string) {
  return transaction(async sql => {
    const rights = await authority(sql, actor);
    const target = (await sql.query<{name: string; role: Role}>(
      'SELECT name,role FROM users WHERE id=$1 AND disabled_at IS NULL FOR UPDATE', [userId])).rows[0];
    if (!target || actor === userId || (!rights.admin && (!rights.department || target.role === 'admin' ||
      !(await sql.query('SELECT 1 FROM department_members WHERE user_id=$1 AND department_id=$2 FOR SHARE', [userId, rights.department])).rows.length))) {
      throw new AppError(403, 'You do not have access to end these sessions.');
    }
    // Fence sign-ins that verified credentials before this transaction obtained the user lock.
    await sql.query('UPDATE users SET access_version=access_version+1 WHERE id=$1', [userId]);
    const deleted = await sql.query('DELETE FROM sessions WHERE user_id=$1 RETURNING user_id', [userId]);
    const revoked = deleted.rows.length;
    await audit(actor, 'revoke-sessions', 'department', rights.department ?? 'installation', target.name + ' · ' + userId + ' · ' + revoked + ' sessions ended', sql);
    return { revoked };
  });
}

export const enterpriseEndpoints = [
  route('GET', /^enterprise$/, ({ user }) => governance(user.id)),
  route('POST', /^enterprise$/, async ({ user, request }) => changeDepartment(user.id, await readBody(request, input)), 'admin'),
  route('POST', /^enterprise\/revoke$/, async ({ user, request }) =>
    revokeSessions(user.id, (await readBody(request, z.strictObject({ user: z.uuid() }))).user), 'marketer'),
];
