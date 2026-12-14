// B11. The existing Listmonk split decides both subject and body. Draw equal arms
// from that assignment. Keep HMACs and subscriber IDs so a later list edit, a new
// subscriber or an address change cannot add recipients to the second send.
import { createHash } from 'node:crypto';
import type { Campaign, CampaignInput, CampaignLinkStat, DateRange } from '@/contracts';
import type { AudienceEstimate, NewsletterDraft, NewsletterExperiment } from '@/contracts/studio';
import { AppError, emailKey } from '../config';
import { db, transaction, type Sql } from '../db';
import { audit } from '../events';
import { schedulePlatformJob } from '../platform/jobs';
import { assignment, clickTotals } from './newsletter-variants';

export type Member = { id: number; email: string };
type Held = Record<string, number>;
type Arm = 'A' | 'B';
export type Estimate = (include: number[], exclude: number[], collect?: Member[]) => Promise<AudienceEstimate>;
export type CohortEngine = {
  snapshot?(members: Member[], label: string): Promise<number>;
  links?(id: number, range: DateRange): Promise<CampaignLinkStat[]>;
  prepare?(lists: number[]): Promise<void>;
  get(id: number): Promise<Campaign>;
  create(input: CampaignInput): Promise<Campaign>;
  start(id: number): Promise<void>;
};

export function sampleCohort(id: string, members: Member[], percent: number) {
  const held: Held = {};
  const seen = new Set<number>();
  const arms: Record<Arm, { member: Member; key: string; rank: string }[]> = { A: [], B: [] };
  for (const member of members) {
    const key = emailKey(member.email);
    if (!member.email || seen.has(member.id) || held[key]) throw new AppError(409, 'The audience changed while counting.');
    seen.add(member.id);
    held[key] = member.id;
    const rank = createHash('sha256').update(id + '/rank/' + key).digest('hex');
    arms[assignment(id, member.email)].push({ member, key, rank });
  }
  const size = Math.floor(members.length * percent / 200);
  if (!size || arms.A.length < size || arms.B.length < size || members.length <= size * 2) {
    throw new AppError(409, 'Choose a larger audience or change the sample percentage to make two equal test groups.');
  }
  const sample = Object.values(arms).flatMap(arm => arm.sort((a, b) => a.rank.localeCompare(b.rank)).slice(0, size)
    .map(({ member, key }) => { delete held[key]; return member; }));
  return { sample, held };
}

export function remainingMembers(held: Held, current: Member[]) {
  return current.filter(m => held[emailKey(m.email)] === m.id);
}

export async function eligibleMembers(include: number[], exclude: number[], estimate: Estimate) {
  const members: Member[] = [];
  const result = await estimate(include, exclude, members);
  if (result.sampled || result.eligible !== members.length) {
    throw new AppError(409, 'Choose lists with a complete audience count for a timed test.');
  }
  return members;
}

type RecordRow = {
  draft_id: string; run_id: string; sample_id: number; sample_size: number; held_size: number;
  held: Held; variants: Record<Arm, CampaignInput>; state: 'sampling' | 'waiting' | 'submitting' | 'sending' | 'sent' | 'stopped';
  decide_at: Date | null; clicks: NewsletterExperiment['clicks']; winner: Arm | null; remainder_id: number | null;
  released: number; note: string; updated_at: Date;
};
type Run = RecordRow & {
  active: boolean; approved_by: string | null; approved_at: Date; snapshot_list_id: number; status: string;
  window_hours: number; list_ids: number[]; excluded_list_ids: number[];
};
type Job = { id: string; run: string };
export const holdbackJob = 'studio.newsletter-holdback';
const poll = (job: Job, client: Sql, runAt = new Date(Date.now() + 60_000)) =>
  schedulePlatformJob(holdbackJob, job.run, job, { client, runAt });

export async function registerHoldback(client: Sql, draft: NewsletterDraft, campaign: number,
  cohort: ReturnType<typeof sampleCohort>, variants: Record<Arm, CampaignInput>) {
  const result = await client.query<{ run_id: string }>(
    `INSERT INTO newsletter_holdbacks (draft_id, sample_id, sample_size, held_size, held, variants)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING run_id`,
    [draft.id, campaign, cohort.sample.length, Object.keys(cohort.held).length, cohort.held, variants]);
  const when = draft.sendMode === 'schedule' ? Date.parse(draft.sendAt!) : Date.now();
  await poll({ id: draft.id, run: result.rows[0].run_id }, client, new Date(when + 60_000));
}

export async function holdbackReport(id: string): Promise<NewsletterExperiment | undefined> {
  const row = (await db.query<RecordRow>(
    `SELECT sample_size, held_size, released, decide_at, winner, clicks, state, note, remainder_id
     FROM newsletter_holdbacks WHERE draft_id=$1`, [id])).rows[0];
  if (!row) return;
  return {
    clicks: row.clicks, reason: row.note,
    holdback: {
      sample: row.sample_size, held: row.held_size, released: row.released,
      decideAt: row.decide_at?.toISOString() ?? null, winner: row.winner, remainderId: row.remainder_id,
      canStop: ['sampling','waiting'].includes(row.state),
    },
  };
}

async function stop(client: Sql, id: string, note: string, actor: string | null = null) {
  await client.query(`UPDATE newsletter_holdbacks SET state='stopped', note=$2, held='{}', variants='{}',
    updated_at=now() WHERE draft_id=$1`, [id, note]);
  await client.query(`UPDATE newsletter_drafts SET status='cancelled', updated_at=now(), version=version+1
    WHERE id=$1 AND status IN ('sending','scheduled')`, [id]);
  await audit(actor, 'remainder_stopped', 'newsletter_draft', id, note, client);
}

export async function stopHoldback(id: string, actor: string) {
  await transaction(async client => {
    const found = await client.query(`SELECT 1 FROM newsletter_holdbacks h JOIN newsletter_drafts n ON n.id=h.draft_id
      JOIN users u ON u.id=$2 AND u.disabled_at IS NULL AND u.role IN ('admin','marketer')
      WHERE h.draft_id=$1 AND h.state IN ('sampling','waiting') AND n.status IN ('sending','scheduled')
      AND (n.approved_by=u.id OR u.role='admin') FOR UPDATE OF h`, [id, actor]);
    if (!found.rows.length) throw new AppError(409, 'Only the approver or an administrator can stop an unsubmitted remainder.');
    await stop(client, id, 'Remainder stopped by a team member. The sample campaign is separate.', actor);
  });
}

async function authorised(actor: string | null, client: Sql) {
  return (await client.query(`SELECT 1 FROM users WHERE id=$1 AND disabled_at IS NULL
    AND role IN ('admin','marketer')
    AND (role='admin' OR NOT EXISTS (SELECT 1 FROM record_owners WHERE owner_id<>$1)) FOR SHARE`, [actor])).rows.length > 0;
}

// A reserved campaign is read back only. A timeout or crash between reserving
// and starting can leave a draft for human review, but cannot trigger a resend.
async function reconcile(client: Sql, job: Job, row: Run, engine: CohortEngine) {
  const campaign = await engine.get(row.remainder_id!);
  if (campaign.id !== row.remainder_id) throw new Error('Remainder campaign mismatch');
  if (campaign.status === 'cancelled') return stop(client, job.id, 'Remainder cancelled in the newsletter engine.');
  if (campaign.status === 'finished') {
    await client.query(`UPDATE newsletter_holdbacks SET state='sent', note='The remainder campaign finished.', updated_at=now()
      WHERE draft_id=$1`, [job.id]);
    await client.query(`UPDATE newsletter_drafts SET status='sent', updated_at=now(), version=version+1 WHERE id=$1`, [job.id]);
    await audit(null, 'remainder_finished', 'newsletter_draft', job.id, String(campaign.id), client);
    return;
  }
  if (['running','paused','scheduled'].includes(campaign.status)) {
    await client.query(`UPDATE newsletter_holdbacks SET state='sending', note=$2, updated_at=now() WHERE draft_id=$1`,
      [job.id, 'Remainder campaign is ' + campaign.status + '.']);
  }
  await poll(job, client, new Date(Date.now() + (campaign.status === 'draft' ? 600_000 : 60_000)));
}

export async function runHoldback(job: Job, engine: CohortEngine, estimate: Estimate, attempt: number) {
  try {
    const reservation = await transaction(async client => {
      const row = (await client.query<Run>(`SELECT h.*, n.approved_by, n.approved_at, n.status, n.snapshot_list_id,
          EXISTS(SELECT 1 FROM users WHERE id=n.approved_by AND disabled_at IS NULL AND role IN ('admin','marketer')) AS active,
          n.window_hours, n.list_ids, n.excluded_list_ids FROM newsletter_holdbacks h JOIN newsletter_drafts n ON n.id=h.draft_id
          WHERE h.draft_id=$1 AND h.run_id=$2 AND h.sample_id=n.engine_campaign_id AND h.state NOT IN ('sent','stopped')
          FOR UPDATE OF h`, [job.id, job.run])).rows[0];
      if (!row) return;
      if (row.status === 'launching') return poll(job, client);
      if (row.status === 'cancelled') return stop(client, job.id, 'Sample cancelled. Remainder withheld.');
      if (!['sending','scheduled'].includes(row.status)) return;
      if (row.remainder_id) return reconcile(client, job, row, engine);
      if (!engine.links || !engine.snapshot) throw new Error('Timed tests require the newsletter engine.');
      if (!row.active) return stop(client, job.id, 'The approver no longer has sending access.');
      const sample = await engine.get(row.sample_id);
      if (sample.id !== row.sample_id || !sample.tags?.includes('newsletter-ab') ||
          sample.listIds.length !== 1 || sample.listIds[0] !== row.snapshot_list_id) {
        return stop(client, job.id, 'The original sample campaign changed. Remainder withheld.');
      }
      if (['cancelled','draft'].includes(sample.status)) return stop(client, job.id, 'Sample cancelled or unscheduled. Remainder withheld.');
      if (sample.status !== 'finished') return poll(job, client);
      if (sample.metrics.sent !== row.sample_size) return stop(client, job.id, 'Sample send count could not be confirmed.');
      if (!row.decide_at) {
        const deadline = new Date(Date.now() + row.window_hours * 3_600_000);
        await client.query(`UPDATE newsletter_holdbacks SET state='waiting', decide_at=$2, updated_at=now(),
          note='Collecting tagged clicks. Ties go to A.' WHERE draft_id=$1`, [job.id, deadline]);
        await client.query(`UPDATE newsletter_drafts SET status='sending', updated_at=now(), version=version+1 WHERE id=$1`, [job.id]);
        return poll(job, client, deadline);
      }
      if (row.decide_at.getTime() > Date.now()) return poll(job, client, row.decide_at);
      if (sample.metrics.clicks === null) throw new Error('Click tracking unavailable');
      const links = await engine.links(sample.id, { startAt: row.approved_at.getTime(), endAt: row.decide_at.getTime() });
      // Listmonk 6.2.0 queries/campaigns.sql:271–276 caps the link report at 50.
      if (links.length >= 50 || links.some(l => !Number.isSafeInteger(l.count) || l.count < 0)) {
        return stop(client, job.id, 'The click report may be incomplete. Remainder withheld.');
      }
      const clicks = clickTotals(job.id, links);
      const winner = clicks.B > clicks.A ? 'B' : 'A';
      await engine.prepare?.([...row.list_ids, ...row.excluded_list_ids]);
      const members = remainingMembers(row.held, await eligibleMembers(row.list_ids, row.excluded_list_ids, estimate));
      await client.query('UPDATE newsletter_holdbacks SET winner=$2, clicks=$3 WHERE draft_id=$1', [job.id, winner, clicks]);
      if (!members.length) return stop(client, job.id, 'Nobody in the remainder is still eligible.');
      const snapshot = await engine.snapshot(members, job.id + ' · remainder');
      const variant = row.variants[winner];
      const made = await engine.create({ ...variant, name: variant.name.slice(0, 100) + ' · winner ' + winner,
        listIds: [snapshot], tags: [...(variant.tags ?? []), 'newsletter-winner'] });
      if (made.status !== 'draft' || made.id === sample.id || made.listIds.length !== 1 || made.listIds[0] !== snapshot) {
        throw new Error('Remainder draft could not be verified.');
      }
      if (!await authorised(row.approved_by, client)) return stop(client, job.id, 'The approver no longer has sending access.');
      await client.query(`UPDATE newsletter_holdbacks SET state='submitting', remainder_id=$2, released=$3, held='{}', variants='{}',
        note='Remainder launch unconfirmed. Check the engine report. No automatic resend.', updated_at=now() WHERE draft_id=$1`,
        [job.id, made.id, members.length]);
      await audit(row.approved_by, 'remainder_reserved', 'newsletter_draft', job.id,
        JSON.stringify({ winner, clicks, campaign: made.id, recipients: members.length, deadline: row.decide_at }), client);
      await poll(job, client);
      return made.id;
    });
    if (reservation) {
      await engine.start(reservation);
      await db.query(`UPDATE newsletter_holdbacks SET state='sending', note='Remainder submitted to the newsletter engine.', updated_at=now()
        WHERE run_id=$1 AND state='submitting' AND remainder_id=$2`, [job.run, reservation]);
    }
  } catch (error) {
    if (attempt >= 8) {
      await transaction(async client => {
        const pending = await client.query(`SELECT 1 FROM newsletter_holdbacks WHERE run_id=$1 AND draft_id=$2
          AND state IN ('sampling','waiting') FOR UPDATE`, [job.run, job.id]);
        if (pending.rows.length) await stop(client, job.id, 'Could not verify the campaign, tracking or audience after repeated attempts. Remainder withheld.');
      });
    }
    throw error;
  }
}
