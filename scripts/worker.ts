import { setTimeout as wait } from 'node:timers/promises';
import { applySuppressionRemoval, eraseContact, propagateSuppression, runContactImport, sweepEngineSuppressions, syncContact, syncSegment } from '../src/server/audience';
import { appOrigin, logError, requiredEnv } from '../src/server/config';
import { db } from '../src/server/db';
import { createRelay, runCampaignRefresh, sweepScheduledRefreshes } from '../src/server/delivery';
import { claimJob, enqueueReconciliation, finishJob, maintainJobs, renewLease } from '../src/server/jobs';
import type { Job } from '../src/server/jobs';
import { listmonk } from '../src/server/listmonk';
import { runPlatformJob } from '../src/server/platform/jobs';

let running = true;
let cursor = 0;
let reconcileAt = 0;

let priorDelivery = false;
let samplesChecked = false;
const relay = createRelay();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { running = false; });
}

async function run(job: Job, parallel: number) {
  switch (job.kind) {
    case 'contact_sync': return syncContact(job.payload.contactId);
    case 'segment_sync': return syncSegment(job.payload.segmentId, job.payload.page);
    case 'suppress': return propagateSuppression(job.payload.contactId, job.payload.reason);
    case 'unsuppress': return applySuppressionRemoval(job.payload.contactId, job.payload.emailKey);
    case 'erase': return eraseContact(job.payload.contactId);
    case 'contact_import': return runContactImport(job.payload.importId, Date.now, job, parallel);
    case 'campaign_refresh': return runCampaignRefresh(job.payload.campaignId, job.payload.runId);
    case 'platform': return runPlatformJob(job.payload, job.attempts);
  }
}

async function housekeeping() {
  let delivery = false;
  try {
    const config = await listmonk.configureDelivery({
      fromEmail: requiredEnv('SMTP_FROM_EMAIL'),
      publicUrl: appOrigin(),
      smtpHost: requiredEnv('SMTP_GATEWAY_HOST'),
      smtpPort: Number(process.env.SMTP_GATEWAY_PORT) || 2525,
      smtpUser: requiredEnv('SMTP_LISTMONK_USERNAME'),
      smtpPassword: requiredEnv('SMTP_LISTMONK_PASSWORD'),
    });
    if (config.changed) await wait(2500);
    if ((await listmonk.health()).status === 'ready' && !config.needsRestart) {
      delivery = await relay.verify();
      if (!samplesChecked) {
        await listmonk.removeInstallSample();
        samplesChecked = true;
      }
    }
  } catch (error) {
    logError('delivery-setup', error);
  }
  await db.query(
    `INSERT INTO settings (key, value) VALUES ('worker', jsonb_build_object('at', now(), 'delivery', $1::boolean))
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [delivery],
  );
  if (delivery && !priorDelivery) console.info('Newsletter delivery connection is ready.');
  priorDelivery = delivery;
  await maintainJobs();
  // Opens, holds and resumes pre-send refreshes for scheduled newsletters (DEL-22).
  try {
    await sweepScheduledRefreshes();
  } catch (error) {
    logError('campaign-refresh-sweep', error);
  }
  try {
    await sweepEngineSuppressions();
  } catch (error) {
    logError('suppression-sweep', error);
  }
  // Manual changes and suppression jobs are still queued immediately. Avoid
  // continuously re-queuing the same small directory during a bulk import.
  if (Date.now() < reconcileAt) return;
  const records = await db.query<{ contact_id: string }>(
    `SELECT contact_id FROM contact_state c WHERE consent = 'opted_in' AND contact_id > $1
     AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.email_key = c.email_key)
     ORDER BY contact_id LIMIT 20`,
    [cursor],
  );
  for (const row of records.rows) {
    const id = Number(row.contact_id);
    try {
      // Queue only. syncContact reads current consent, identity and both engines'
      // suppression state at execution. Do not repeat those requests on the claim loop.
      await enqueueReconciliation(id);
    } catch (error) {
      logError('audience-reconcile', error);
    }
    cursor = id;
  }
  if (records.rows.length < 20) {
    cursor = 0;
    reconcileAt = Date.now() + 5 * 60_000;
  }
}

async function maintenanceLoop() {
  while (running) {
    const started = Date.now();
    try {
      await housekeeping();
    } catch (error) {
      logError('worker-maintenance', error);
    }
    const next = Math.max(started + 30_000, Date.now() + 15_000);
    while (running && Date.now() < next) await wait(750);
  }
}

async function consume(lane?: 'interactive' | 'bulk') {
  let slot = 0;
  while (running) {
    try {
      const job = await claimJob(lane ?? slot++);
      if (!job) {
        await wait(750);
        continue;
      }
      const heartbeat = setInterval(() => {
        void renewLease(job).then(held => {
          if (!held) clearInterval(heartbeat);
        }).catch(error => logError('worker-lease', error));
      }, 60_000);
      let failure: unknown;
      try {
        await run(job, lane === 'bulk' ? 2 : 1);
      } catch (error) {
        logError('job-' + job.kind, error);
        failure = error ?? new Error('Job failed');
      } finally {
        clearInterval(heartbeat);
      }
      await finishJob(job, failure);
    } catch (error) {
      logError('worker', error);
      await wait(3000);
    }
  }
}

// Four concurrent rows at most. Two single-row consumers keep short uploads
// moving while the two-row consumer favours bulk work. Idle slots help either.
await Promise.all([maintenanceLoop(), consume('interactive'), consume('interactive'), consume('bulk'), consume()]);
await db.close();
