// The legacy single-contact action and bulk directory action share the same
// authority checks. The engine owns lifecycle stage and confirms each write.
import { z } from 'zod';
import type { Stage, User } from '@/contracts';
import { bulkUpdateContacts, contactDetail } from '../audience';
import { AppError } from '../config';
import { transaction } from '../db';
import { devPreviewBulkContacts, devPreviewContacts, devPreviewStages, isDevPreviewMode } from '../dev-preview';
import { audit, emitEvent } from '../events';
import { readBody } from '../http';
import { mautic } from '../mautic';
import { id, numberId, type Entry } from '../routes/shared';
import { route } from './record-route';
import { UpstreamError } from '../upstream';
import { lockEditableRecords } from './record-access';

const stageInput = z.object({ stageId: numberId.nullable() });
const bulkStageInput = stageInput.extend({
  rows: z.array(z.object({ id: numberId, expectedStageId: numberId.nullable() })).min(1).max(100),
});
const ids = z.array(numberId).min(1).max(100);
const tag = z.string().trim().min(1).max(70).refine(value => !value.startsWith('-'), 'Choose a tag without a leading hyphen.');
const bulkInput = z.discriminatedUnion('action', [
  z.object({ ids, action: z.literal('add_tag'), tag }),
  z.object({ ids, action: z.literal('remove_tag'), tag }),
  z.object({ ids, action: z.literal('add_segment'), segmentId: numberId }),
  z.object({ ids, action: z.literal('adjust_points'), points: z.number().int().min(-10000).max(10000).refine(v => v !== 0) }),
]);

async function stageFor(stageId: number | null): Promise<Stage | null> {
  if (stageId === null) return null;
  const stages = isDevPreviewMode() ? devPreviewStages() : await mautic.stages();
  const stage = stages.find(item => item.id === stageId && item.published);
  if (!stage) throw new AppError(409, 'Choose a published lifecycle stage and try again.');
  return stage;
}

async function changeStage(actor: User, id: number, stage: Stage | null, expectedStageId?: number | null) {
  return transaction(async client => {
    await lockEditableRecords(client, actor, 'contact', [id]);
    const sample = isDevPreviewMode();
    const current = sample ? devPreviewContacts().find(item => item.id === id) : await mautic.contact(id);
    if (!current) throw new AppError(404, 'Contact not found.');
    const fromStageId = current.stageId ?? null;
    const fromStageName = current.stageName ?? null;
    const toStageId = stage?.id ?? null;
    const toStageName = stage?.name ?? null;
    if (fromStageId === toStageId) return 'unchanged';
    if (expectedStageId !== undefined && fromStageId !== expectedStageId) return 'conflict';
    if (sample) {
      current.stageId = toStageId;
      current.stageName = toStageName;
      current.updatedAt = new Date().toISOString();
    } else {
      // StageApiController.php:62–122 in Mautic 7.2.2 acknowledges the request
      // with a success flag, so re-read before recording the transition.
      if (stage) await mautic.setContactStage(id, stage.id);
      else if (fromStageId) await mautic.removeContactStage(id, fromStageId);
      const saved = await mautic.contact(id);
      if (saved.id !== id || (saved.stageId ?? null) !== toStageId) throw new UpstreamError('mautic', 502, 'The stage change could not be confirmed. Refresh before retrying.');
    }
    await emitEvent({
      type: 'contact.updated', contactId: id, actorId: actor.id, entityType: 'contact', entityId: String(id),
      properties: { field: 'stage', fromStageId, fromStageName, toStageId, toStageName },
    }, client);
    await audit(actor.id, 'set_lifecycle_stage', 'contact', String(id), (fromStageName ?? 'None') + ' → ' + (toStageName ?? 'None'), client);
    await client.query("INSERT INTO activity (description, href) VALUES ('Contact lifecycle stage updated', $1)", ['/audience/' + id]);
    return 'updated';
  });
}

export const lifecycleEndpoints: Entry[] = [
  route('POST', /^contacts\/(\d+)\/stage$/, async context => {
    const contactId = id(context);
    const { stageId } = await readBody(context.request, stageInput);
    await changeStage(context.user, contactId, await stageFor(stageId));
    return isDevPreviewMode() ? devPreviewContacts().find(item => item.id === contactId) : contactDetail(contactId);
  }, 'marketer'),
  route('POST', /^crm\/contacts\/lifecycle$/, async ({ request, user }) => {
    const { rows, stageId } = await readBody(request, bulkStageInput);
    const selected = rows.map(row => row.id);
    if (new Set(selected).size !== rows.length) throw new AppError(400, 'Select each contact once.');
    // Refuse a forbidden selection before starting. Recheck on each row because
    // ownership or membership can change while an engine is processing a batch.
    await transaction(client => lockEditableRecords(client, user, 'contact', selected));
    const stage = await stageFor(stageId);
    const result = { updated: 0, unchanged: 0, conflicts: [] as number[], unconfirmed: [] as number[] };
    for (const row of rows) {
      try {
        const outcome = await changeStage(user, row.id, stage, row.expectedStageId);
        if (outcome === 'conflict') result.conflicts.push(row.id);
        else result[outcome]++;
      } catch (error) {
        if (error instanceof UpstreamError || error instanceof AppError && [403, 404].includes(error.status)) result.unconfirmed.push(row.id);
        else throw error;
      }
    }
    return result;
  }, 'marketer'),
  route('POST', /^contacts\/bulk$/, async ({ request, user }) => {
    const input = await readBody(request, bulkInput);
    input.ids = [...new Set(input.ids)];
    return transaction(async client => {
      await lockEditableRecords(client, user, 'contact', input.ids);
      const result = isDevPreviewMode() ? devPreviewBulkContacts(input) : await bulkUpdateContacts(input, client);
      await audit(user.id, input.action, 'contact', 'bulk', 'Updated ' + result.updated + ' contacts', client);
      return result;
    });
  }, 'marketer'),
];
