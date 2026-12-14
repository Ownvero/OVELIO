import type { FlowGraph, FlowTrigger } from '@/contracts/journeys';
import { findStarterKit } from '@/templates/kits';
import { AppError } from '../config';
import type { Sql } from '../db';
import { bindingIds } from '../sites/booking-links';
import { emailBlocker } from '../studio/content-safety';
import type { KitApplyResult } from './kits';

export async function kitBookingType(client: Sql, pageId?: string) {
  if (!pageId) return null;
  const page = (await client.query<{ published_html: string }>(
    "SELECT published_html FROM landing_pages WHERE id::text=$1 AND status='published'", [pageId])).rows[0];
  const ids = bindingIds(page?.published_html ?? '');
  if (ids.length !== 1) return null;
  return (await client.query<{ id: string }>('SELECT id FROM calendar_booking_types WHERE active AND id::text=$1', [ids[0]])).rows[0]?.id ?? null;
}

/** The installation record survives graph edits. Re-check it on publication,
 * resume and rollback, so removing a filter in the editor cannot silently
 * expand the audience or attach a separate, calendar-dependent draft. */
export async function checkKitPublication(client: Sql, id: string, snapshot: { graph: FlowGraph; triggers: FlowTrigger[] }, republish = false) {
  const run = (await client.query<{ result: KitApplyResult }>(
    `SELECT result FROM starter_kit_runs WHERE status='completed' AND result->'created' @> $1::jsonb LIMIT 1`,
    [JSON.stringify([{ type: 'flow', id }])])).rows[0]?.result;
  if (!run) return;
  const kit = findStarterKit(run.kitKey);
  const trigger = snapshot.triggers[0];
  if (!kit || snapshot.triggers.length !== 1 || trigger.type !== kit.trigger.type || trigger.filters?.kitKey !== kit.key) {
    throw new AppError(422, 'Use the original consent-scoped trigger. For a legacy kit, install a new draft and review the audience.');
  }
  const asset = (step: string) => run.created.find(item => item.step === step)?.id;
  if (kit.trigger.type === 'form.submitted') {
    const formId = asset('form');
    if (!formId || trigger.filters.formId !== formId || !(await client.query(
      `SELECT 1 FROM forms WHERE id=$1 AND status='published' AND settings->'consent'->>'enabled'='true'
         AND btrim(settings->'consent'->>'text')<>''`, [formId])).rows.length) {
      throw new AppError(422, 'Publish the original kit form with an explicit email opt-in before enabling this workflow.');
    }
  } else if (kit.trigger.type === 'appointment.completed') {
    const typeId = await kitBookingType(client, asset('page'));
    if (!typeId || trigger.filters.pageId !== asset('page')) {
      throw new AppError(422, 'Publish this kit’s original booking page with one dedicated, active booking type first.');
    }
    if (!republish && trigger.filters.bookingTypeId !== typeId) {
      throw new AppError(422, 'The booking type changed. Check the audience and publish the workflow again.');
    }
    // Pin the reviewed type. Later page edits must never redirect the audience.
    trigger.filters.bookingTypeId = typeId;
  } else if (trigger.filters.tag !== `${kit.trigger.tag}-${run.campaignId}`) {
    throw new AppError(422, 'Use this campaign’s original audience tag. Check attendance or customer eligibility and email consent before tagging.');
  }
  const ids = snapshot.graph.nodes.filter(node => node.type === 'send_email').map(node => String(node.config.designId));
  if (kit.emails.some((step, index) => step.manual && ids.includes(asset(`email-${index + 1}`) ?? ''))) {
    throw new AppError(422, 'Keep event reminders, attendee follow-ups and launch announcements separate. Confirm the date and audience first.');
  }
  if (!ids.length) return;
  const designs = (await client.query<{ name: string; html: string; version: number; subject: string }>(
    "SELECT name, html, version, subject FROM designs WHERE kind='email' AND status<>'archived' AND id::text = ANY($1::text[]) FOR SHARE", [ids])).rows;
  if (designs.length !== new Set(ids).size) throw new AppError(422, 'Choose an available email for each automatic step.');
  for (const design of designs) {
    const issue = emailBlocker(design.html);
    if (issue || !design.subject.trim() || !design.html.trim() || Number(design.version) < 2) {
      throw new AppError(422, `Review and save “${design.name}” before publishing. ${issue || 'Confirm the subject, content, audience and timing.'}`);
    }
  }
}
