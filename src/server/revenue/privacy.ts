import { AppError, emailKey } from '../config';
import type { Sql } from '../db';

// A marketing unsubscribe is independent of purchased access. Erasure retires the login itself.
export async function erasurePending(client: Sql, email: string) {
  return (await client.query("SELECT 1 FROM suppressions WHERE email_key = $1 AND reason = 'erasure'", [emailKey(email)])).rows.length > 0;
}

export async function checkPurchaser(client: Sql, email: string) {
  if (await erasurePending(client, email)) throw new AppError(409, 'This contact has an erasure request.');
}

export async function retirePortal(client: Sql, contactId: number, erase = false) {
  await client.query(`UPDATE rev_members SET code_hash = NULL, code_expires = NULL, session_hash = NULL, session_expires = NULL
    WHERE contact_id = $1`, [contactId]);
  await client.query(`UPDATE rev_posts SET status = 'hidden',
    alias = CASE WHEN $2 THEN 'Former member' ELSE alias END,
    body = CASE WHEN $2 THEN '' ELSE body END, bio = CASE WHEN $2 THEN '' ELSE bio END
    WHERE member_id IN (SELECT id FROM rev_members WHERE contact_id = $1)`, [contactId, erase]);
  await client.query('UPDATE rev_partners SET stopped_at = now() WHERE contact_id = $1 AND stopped_at IS NULL', [contactId]);
}
