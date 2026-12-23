import type { User } from '@/contracts';
import { z } from 'zod';
import type { InboxConversation, InboxThread, InboxThreadMessage, InboxThreadSummary } from '@/contracts/crm';
import { conversationTagKey, inboxTeamStatuses, maxConversationTags } from '@/contracts/mailbox-team';
import { AppError } from '../config';
import { db } from '../db';
import { inboxContacts } from '../directory';
import { readBody } from '../http';
import { canReadMailbox } from '../mailbox-access';
import { recordVisible } from './record-access';
import { visibleParticipants } from './mailbox-scope';
import { route } from '../routes/shared';
import { conversationTag, threadTagLabels } from './mailbox-team';
import { csvResponse, uuid } from './shared';

type ConversationRow = {
  scope: object[]; contact_id: string; subject: string; body: string; direction: InboxConversation['direction'];
  at: Date; count: string; source: InboxConversation['source']; email: string | null;
};

// Resolve access once per mailbox in the same statement as the search. Only
// narrow IDs and dates enter the sort. Fetch content for the winners only.
const inboxAccess = `viewer AS MATERIALIZED (
  SELECT id,access_version FROM users WHERE id=$1 AND disabled_at IS NULL AND role=$3 AND role IN ('admin','marketer')
), allowed AS MATERIALIZED (
  SELECT box.id,box.connection_id,owner.access_version,member.grant_id
  FROM crm_mailboxes box JOIN users owner ON owner.id=box.user_id
  LEFT JOIN crm_mailbox_members member ON member.mailbox_id=box.id AND member.user_id=$1
  WHERE ${canReadMailbox('box.id', '$1')}
), permission AS (
  SELECT concat_ws('/',viewer.access_version,
    (SELECT string_agg(concat_ws(':',id,connection_id,access_version,grant_id),',' ORDER BY id) FROM allowed)
  ) AS stamp FROM viewer
)`;

const inboxSql = `WITH ${inboxAccess}, matched AS (
  SELECT a.contact_id, a.company_id, a.deal_id, a.occurred_at AS at, a.id, true AS activity
  FROM activities a LEFT JOIN messages m ON m.id=a.message_id
  WHERE a.type='email' AND a.contact_id IS NOT NULL
    AND (a.mailbox_id IS NULL OR a.mailbox_id=ANY(ARRAY(SELECT id FROM allowed)))
    AND (m.mailbox_id IS NULL OR m.mailbox_id=a.mailbox_id)
    AND (m.contact_id IS NULL OR m.contact_id=a.contact_id)
    AND ($2='' OR strpos(lower(a.subject),lower($2))>0
      OR strpos(lower(concat_ws(' ',a.subject,a.body,m.to_email)),lower($2))>0)
  UNION ALL
  SELECT m.contact_id, NULL::bigint, NULL::uuid, m.created_at, m.id, false
  FROM messages m WHERE m.category='sales' AND m.contact_id IS NOT NULL
    AND (m.mailbox_id IS NULL OR m.mailbox_id=ANY(ARRAY(SELECT id FROM allowed)))
    AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.message_id=m.id)
    AND ($2='' OR strpos(lower(m.subject),lower($2))>0
      OR strpos(lower(concat_ws(' ',m.subject,m.status_reason,m.to_email)),lower($2))>0)
), scopes AS MATERIALIZED (
  -- One row per exact access scope. Keep STABLE permission checks outside
  -- this grouping so repeat correspondence with one contact costs one check.
  SELECT DISTINCT ON (contact_id,company_id,deal_id) *,
    count(*) OVER (PARTITION BY contact_id,company_id,deal_id) AS messages
  FROM matched ORDER BY contact_id,company_id,deal_id,at DESC,id DESC
), permitted AS MATERIALIZED (
  SELECT k.* FROM scopes k
  WHERE ${recordVisible('$1',{contactId:'k.contact_id',companyId:'k.company_id',dealId:'k.deal_id'})}
), latest AS (
  SELECT DISTINCT ON (contact_id) *,sum(messages) OVER (PARTITION BY contact_id) AS count,
    jsonb_agg(jsonb_build_object('contact_id',contact_id::text,'company_id',company_id::text,'deal_id',deal_id))
      OVER (PARTITION BY contact_id) AS scope
  FROM permitted ORDER BY contact_id,at DESC,id DESC
), recent AS MATERIALIZED (
  SELECT * FROM latest ORDER BY at DESC,id DESC LIMIT 100
)
SELECT permission.stamp,r.scope,r.contact_id,r.at,r.count,coalesce(a.subject,m.subject) AS subject,
  left(coalesce(a.body,m.status_reason),200) AS body,CASE WHEN r.activity THEN a.direction ELSE 'outbound' END AS direction,
  CASE WHEN coalesce(a.mailbox_id,m.mailbox_id) IS NOT NULL THEN 'mailbox' WHEN r.activity THEN 'logged' ELSE 'sent' END AS source,
  m.to_email AS email
FROM permission CROSS JOIN recent r
LEFT JOIN activities a ON r.activity AND a.id=r.id
LEFT JOIN messages m ON m.id=CASE WHEN r.activity THEN a.message_id ELSE r.id END
ORDER BY r.at DESC,r.id DESC`;

async function inbox(viewer: User, query: string): Promise<InboxConversation[]> {
  const { rows } = await db.query<ConversationRow & { stamp: string }>(inboxSql, [viewer.id, query, viewer.role]);
  const contacts = await inboxContacts(rows.map(row => Number(row.contact_id)), viewer);
  const conversations = rows.map(row => {
    const contactId = Number(row.contact_id);
    const contact = contacts.get(contactId);
    return {
      contactId, contactName: contact?.name ?? row.email ?? 'Unknown contact', contactEmail: contact?.email ?? row.email ?? '',
      subject: row.subject, snippet: row.body.slice(0, 200), direction: row.direction, at: new Date(row.at).toISOString(),
      count: Number(row.count), source: row.source,
    };
  });
  // Do not pin a grant across directory IO. Re-check the viewer, owners and
  // exact grant instances, including a revoke followed by an immediate regrant.
  const valid = await db.query(
    `WITH ${inboxAccess} SELECT 1 FROM permission WHERE ($2::text IS NULL OR stamp=$2)
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset($4::jsonb) k(contact_id bigint,company_id bigint,deal_id uuid)
        WHERE NOT ${recordVisible('$1',{contactId:'k.contact_id',companyId:'k.company_id',dealId:'k.deal_id'})}
      )`,
    [viewer.id, rows[0]?.stamp ?? null, viewer.role, JSON.stringify(rows.flatMap(r=>r.scope))],
  );
  if (!valid.rowCount) throw new AppError(403, 'Inbox access changed. Reload your conversations.');
  return conversations;
}

// Some historical messages have no provider thread. Treat each as a standalone conversation.
const threadKey = "coalesce(nullif(mm.thread_id, ''), mm.provider_message_id)";

type ThreadMessageRow = {
  provider_message_id: string; contact_id: string | null; subject: string; snippet: string;
  from_email: string; to_emails: string; direction: InboxThreadMessage['direction']; occurred_at: Date;
};

type ReplyRow = {
  provider_message_id: string; thread_id: string; contact_id: string; from_email: string; subject: string;
};

const newestInbound = "mm.direction = 'inbound' AND mm.contact_id IS NOT NULL AND mm.from_email <> '' AND mm.thread_id <> ''";

function toThreadMessage(row: ThreadMessageRow): InboxThreadMessage {
  return {
    id: row.provider_message_id, contactId: row.contact_id == null ? null : Number(row.contact_id),
    subject: row.subject, snippet: row.snippet, fromEmail: row.from_email, toEmails: row.to_emails,
    direction: row.direction, at: new Date(row.occurred_at).toISOString(),
  };
}

const threadFilter = z.object({
  status: z.enum(inboxTeamStatuses).nullable(),
  assignment: z.enum(['mine', 'unassigned']).nullable(),
  tags: z.array(conversationTag).transform(labels => [...new Set(labels.map(conversationTagKey))])
    .refine(keys => keys.length <= maxConversationTags, `Choose up to ${maxConversationTags} different conversation tags.`),
  tagMatch: z.enum(['any', 'all']).default('any'),
});

/** Filter choices come from every readable conversation, including those beyond page one. */
async function listTagChoices(viewerId: string) {
  const { rows } = await db.query<{ label: string }>(
    `SELECT min(t.label) AS label FROM crm_mailbox_thread_tags t
     WHERE ${canReadMailbox('t.mailbox_id', '$1')} AND EXISTS (
       SELECT 1 FROM crm_mailbox_messages mm WHERE mm.mailbox_id = t.mailbox_id AND ${threadKey} = t.thread_key AND ${visibleParticipants('$1')}
     )
     GROUP BY t.tag_key ORDER BY t.tag_key`, [viewerId]);
  return { items: rows.map(row => row.label) };
}

/** One per accessible thread, independent of the inbox page size. Null means no readable mailbox. */
export async function countUnreadThreads(viewerId: string): Promise<number | null> {
  const { rows: [row] } = await db.query<{ readable: boolean; unread: string }>(
    `WITH accessible AS (
       SELECT m.id FROM crm_mailboxes m WHERE ${canReadMailbox('m.id', '$1')}
     ), unread AS (
       SELECT mm.mailbox_id, ${threadKey} AS key
       FROM crm_mailbox_messages mm JOIN accessible a ON a.id = mm.mailbox_id
       LEFT JOIN crm_mailbox_thread_reads r ON r.mailbox_id = mm.mailbox_id AND r.thread_key = ${threadKey} AND r.user_id = $1
       WHERE ${visibleParticipants('$1')} AND mm.direction = 'inbound' AND mm.ingest_order > coalesce(r.read_through, 0)
       GROUP BY mm.mailbox_id, ${threadKey}
     )
     SELECT EXISTS (SELECT 1 FROM accessible) AS readable, count(*) AS unread FROM unread`, [viewerId]);
  return row.readable ? Number(row.unread) : null;
}

type ThreadCriteria = {
  status: string | null; assignment: string | null;
  tag?: string | null; tags?: string[]; tagMatch?: string;
};

export async function listThreads(viewerId: string, query: string, unreadOnly: boolean, input: ThreadCriteria): Promise<InboxThreadSummary[]> {
  const filters = threadFilter.parse({
    ...input, tags: input.tag == null ? input.tags ?? [] : [input.tag, ...(input.tags ?? [])],
  });
  // Tags are unique per mailbox and thread. Count only the requested distinct keys, before limiting results.
  const minimumMatches = filters.tagMatch === 'all' ? filters.tags.length : Math.min(1, filters.tags.length);
  const { rows } = await db.query<ThreadMessageRow & {
    mailbox_id: string; mailbox_email: string; thread_key: string; count: string; unread: boolean;
    status: InboxThreadSummary['status']; assignee_name: string | null; tags: string[];
  }>(
    `WITH ranked AS (
       SELECT mm.*, m.email AS mailbox_email, ${threadKey} AS thread_key,
         row_number() OVER (thread ORDER BY mm.occurred_at DESC, mm.provider_message_id DESC) AS n,
         count(*) OVER thread AS count,
         bool_or(mm.direction = 'inbound' AND mm.ingest_order > coalesce(r.read_through, 0)) OVER thread AS unread,
         bool_or(strpos(lower(concat_ws(' ', mm.subject, mm.snippet, mm.from_email, mm.to_emails)), lower($2)) > 0) OVER thread AS matches
       FROM crm_mailbox_messages mm JOIN crm_mailboxes m ON m.id = mm.mailbox_id
       LEFT JOIN crm_mailbox_thread_reads r ON r.mailbox_id = mm.mailbox_id AND r.thread_key = ${threadKey} AND r.user_id = $1
       WHERE ${canReadMailbox('mm.mailbox_id', '$1')} AND ${visibleParticipants('$1')}
       WINDOW thread AS (PARTITION BY mm.mailbox_id, ${threadKey})
     )
     SELECT r.*, coalesce(t.status, 'open') AS status, assigned.name AS assignee_name,
       ${threadTagLabels('r.mailbox_id', 'r.thread_key')} AS tags
     FROM ranked r LEFT JOIN crm_mailbox_thread_team t ON t.mailbox_id = r.mailbox_id AND t.thread_key = r.thread_key
     LEFT JOIN users assigned ON assigned.id = t.assignee_id AND ${canReadMailbox('r.mailbox_id', 'assigned.id')}
     WHERE n = 1 AND matches AND (NOT $3 OR unread)
       AND ($4::text IS NULL OR coalesce(t.status, 'open') = $4)
       AND ($5::text IS NULL OR ($5 = 'mine' AND assigned.id = $1) OR ($5 = 'unassigned' AND assigned.id IS NULL))
       AND ($7::integer = 0 OR (SELECT count(*) FROM crm_mailbox_thread_tags tags
         WHERE tags.mailbox_id = r.mailbox_id AND tags.thread_key = r.thread_key AND tags.tag_key = ANY($6::text[])) >= $7)
     ORDER BY r.occurred_at DESC, r.mailbox_id, r.provider_message_id DESC LIMIT 100`,
    [viewerId, query, unreadOnly, filters.status, filters.assignment, filters.tags, minimumMatches]);
  return rows.map(row => ({
    ...toThreadMessage(row), mailboxId: row.mailbox_id, mailboxEmail: row.mailbox_email, threadId: row.thread_key, count: Number(row.count),
    unread: row.unread, status: row.status, assigneeName: row.assignee_name, tags: row.tags,
  }));
}

async function readThread(viewerId: string, mailboxId: string, threadId: string): Promise<InboxThread> {
  const { rows } = await db.query<ThreadMessageRow & { read_version: string; unread: boolean; can_reply: boolean }>(
    `SELECT mm.*, coalesce(max(mm.ingest_order) FILTER (WHERE mm.direction = 'inbound') OVER (), 0)::text AS read_version,
       bool_or(mm.direction = 'inbound' AND mm.ingest_order > coalesce(r.read_through, 0)) OVER () AS unread,
       (m.user_id = $3 AND bool_or(${newestInbound}) OVER ()) AS can_reply
     FROM crm_mailbox_messages mm JOIN crm_mailboxes m ON m.id = mm.mailbox_id
     LEFT JOIN crm_mailbox_thread_reads r ON r.mailbox_id = mm.mailbox_id AND r.thread_key = ${threadKey} AND r.user_id = $3
     WHERE mm.mailbox_id = $1 AND ${threadKey} = $2 AND ${canReadMailbox('mm.mailbox_id', '$3')} AND ${visibleParticipants('$3')}
     ORDER BY mm.occurred_at DESC, mm.provider_message_id DESC LIMIT 250`, [mailboxId, threadId, viewerId]);
  if (!rows.length) throw new AppError(404, 'That conversation was not found.');
  const { read_version: readVersion, unread, can_reply: canReply } = rows[0];
  return { mailboxId, threadId, readVersion, unread, canReply, messages: rows.reverse().map(toThreadMessage) };
}

const readInput = z.object({
  read: z.boolean(),
  through: z.string().refine(value => /^\d{1,19}$/.test(value) && BigInt(value) <= 9223372036854775807n).optional(),
});

async function markThread(viewerId: string, mailboxId: string, threadId: string, input: z.infer<typeof readInput>) {
  const { rows: [state] } = await db.query<{ unread: boolean }>(
    `WITH visible AS (
       SELECT $1::uuid AS mailbox_id, $2::text AS thread_key,
         coalesce(max(mm.ingest_order) FILTER (WHERE mm.direction = 'inbound'), 0) AS latest
       FROM crm_mailbox_messages mm WHERE mm.mailbox_id = $1 AND ${threadKey} = $2 AND ${canReadMailbox('mm.mailbox_id', '$3')} AND ${visibleParticipants('$3')}
       HAVING count(*) > 0
     ), saved AS (
       INSERT INTO crm_mailbox_thread_reads AS r (mailbox_id, thread_key, user_id, read_through)
       SELECT mailbox_id, thread_key, $3, CASE WHEN $4 THEN least(latest, coalesce($5::bigint, latest)) ELSE 0 END FROM visible
       ON CONFLICT (mailbox_id, thread_key, user_id) DO UPDATE SET read_through =
         CASE WHEN $4 THEN greatest(r.read_through, excluded.read_through) ELSE 0 END
       RETURNING read_through
     ) SELECT visible.latest > saved.read_through AS unread FROM visible CROSS JOIN saved`,
    [mailboxId, threadId, viewerId, input.read, input.through ?? null],
  );
  if (!state) throw new AppError(404, 'That conversation was not found.');
  return state;
}

async function replyToThread(viewerId: string, mailboxId: string, threadId: string, body: string, requestId?: string) {
  const { rows: [target] } = await db.query<ReplyRow>(
    `SELECT mm.provider_message_id, mm.thread_id, mm.contact_id, mm.from_email, mm.subject
     FROM crm_mailbox_messages mm WHERE mm.mailbox_id = $1 AND mm.thread_id = $2 AND ${newestInbound}
       AND ${canReadMailbox('mm.mailbox_id', '$3', true)} AND ${visibleParticipants('$3')}
     ORDER BY mm.occurred_at DESC, mm.ingest_order DESC LIMIT 1`, [mailboxId, threadId, viewerId],
  );
  if (!target) throw new AppError(404, 'That conversation is unavailable for replies.');
  const to = z.email().max(254).parse(target.from_email.toLowerCase());
  const subject = /^re:/i.test(target.subject) ? target.subject : `Re: ${target.subject}`;
  const { sendFromMailbox } = await import('./mailboxes');
  return sendFromMailbox(mailboxId, {
    contactId: Number(target.contact_id), to, subject, body, dealId: null,
    reply: { threadId: target.thread_id, providerId: target.provider_message_id },
    idempotencyKey: requestId ? `mailbox-reply:${mailboxId}:${viewerId}:${requestId}` : undefined,
  }, { id: viewerId });
}

const search = (query: URLSearchParams) => (query.get('q') ?? '').trim().slice(0, 200);
const providerThreadId = z.string().min(1).max(1024);
const providerItemId = z.string().min(1).max(2048);

export const inboxEndpoints = [
  route('GET', /^sales\/inbox$/, async ({ query, user }) => inbox(user, search(query)), 'marketer'),
  route('GET', /^sales\/inbox\/tags$/, async ({ user }) => listTagChoices(user.id), 'marketer'),
  route('GET', /^sales\/inbox\/threads$/, async ({ query, user }) => listThreads(user.id, search(query), query.get('unread') === 'true', {
    status: query.get('status'), assignment: query.get('assignment'), tags: query.getAll('tag'), tagMatch: query.get('tagMatch') ?? undefined,
  }), 'marketer'),
  route('GET', /^sales\/inbox\/thread$/, async ({ query, user }) =>
    readThread(user.id, uuid.parse(query.get('mailboxId')), providerThreadId.parse(query.get('threadId'))), 'marketer'),
  route('PATCH', /^sales\/inbox\/thread$/, async ({ query, user, request }) =>
    markThread(user.id, uuid.parse(query.get('mailboxId')), providerThreadId.parse(query.get('threadId')), await readBody(request, readInput, 4096)), 'marketer'),
  route('GET', /^sales\/inbox\/message$/, async ({ query, user }) => {
    const { readMessageContent } = await import('./mailbox-reader');
    return readMessageContent(user.id, uuid.parse(query.get('mailboxId')), providerItemId.parse(query.get('messageId')));
  }, 'marketer'),
  route('GET', /^sales\/inbox\/attachment$/, async ({ query, user }) => {
    const { downloadAttachment } = await import('./mailbox-reader');
    return downloadAttachment(user.id, uuid.parse(query.get('mailboxId')), providerItemId.parse(query.get('messageId')), providerItemId.parse(query.get('attachmentId')));
  }, 'marketer'),
  route('POST', /^sales\/inbox\/reply$/, async ({ query, request, user }) => {
    const { body, requestId } = await readBody(request, z.object({ body: z.string().trim().min(1).max(50_000), requestId: uuid.optional() }), 320_000);
    return replyToThread(user.id, uuid.parse(query.get('mailboxId')), providerThreadId.parse(query.get('threadId')), body, requestId);
  }, 'marketer'),
  route('GET', /^sales\/inbox\/export$/, async ({ query, user }) => {
    const rows = await inbox(user, search(query));
    return csvResponse(rows.map(row => [row.contactName, row.contactEmail, row.subject, row.snippet, row.direction, row.at, row.count]),
      ['Contact', 'Email', 'Subject', 'Snippet', 'Direction', 'Latest activity', 'Messages'], 'ownvero-crm-inbox.csv');
  }, 'marketer'),
];
