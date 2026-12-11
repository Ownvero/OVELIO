import { createHash } from 'node:crypto';
import type { CampaignInput, CampaignLinkStat } from '@/contracts';
import type { NewsletterDraft, NewsletterExperiment } from '@/contracts/studio';
import { AppError } from '../config';
import { isDevPreviewMode } from '../dev-preview';

// Listmonk v6.2.0 compiles the subject and HTML as separate templates with Sprig helpers
// (models/campaigns.go:141–197, internal/manager/manager.go:657–681). A single campaign
// applies the same branch to both fields, retaining native dedupe, scheduling and opt-outs.
// The draft id salts the assignment so the same contacts don't always land in group A.
export function assignment(id: string, email: string): 'A' | 'B' {
  return !email || createHash('sha256').update(id + ':' + email.toLowerCase()).digest('hex') < '8' ? 'A' : 'B';
}

export function variantB(draft: NewsletterDraft) {
  if (draft.subjectB === null) throw new AppError(409, 'This newsletter has no variant B.');
  return { ...draft, designId: draft.designBId ?? draft.designId, subject: draft.subjectB };
}

// Add a fragment only to plain absolute links with no existing anchor. Leave query strings,
// existing anchors, personalised links, signed links with fragments and opt-out controls intact.
const plainLink = /(<a\b[^>]*?\shref\s*=\s*)(["'])(https?:\/\/[^"'<>\s{}#]+)\2/gi;
export function hasExperimentLink(html: string) {
  return Boolean(html.match(plainLink));
}

function taggedBody(body: string, id: string, arm: 'A' | 'B') {
  return body.replace(plainLink, (_match, before: string, quote: string, url: string) =>
    before + quote + url.replace(/@TrackLink$/, '') + '#ov-ab-' + id + '-' + arm + quote);
}

/** Both inputs have already passed the sender policy and the studio's Listmonk allow-list. */
export function combineVariants(id: string, a: CampaignInput, b: CampaignInput): CampaignInput {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new AppError(400, 'Invalid newsletter identifier.');
  const condition = `{{ if or (not .Subscriber.Email) (lt (sha256sum (print "${id}:" (lower .Subscriber.Email))) "8") }}`;
  const split = (one: string, two: string) => `${condition}${one}{{ else }}${two}{{ end }}`;
  return {
    ...a, tags: [...(a.tags ?? []), 'newsletter-ab'],
    subject: split(a.subject, b.subject),
    body: split(taggedBody(a.body, id, 'A'), taggedBody(b.body, id, 'B')),
  };
}

export function clickTotals(id: string, links: CampaignLinkStat[]) {
  const counts = { A: 0, B: 0 };
  for (const item of links) {
    if (item.url.endsWith('#ov-ab-' + id + '-A')) counts.A += item.count;
    if (item.url.endsWith('#ov-ab-' + id + '-B')) counts.B += item.count;
  }
  return counts;
}

export async function experimentReport(draft: NewsletterDraft): Promise<NewsletterExperiment> {
  if (draft.subjectB === null || !draft.approvedAt || !draft.engineCampaignId) throw new AppError(409, 'Launch the test before viewing results.');
  if (isDevPreviewMode()) return { clicks: null, reason: 'The preview does not deliver newsletters or collect clicks.' };
  const { listmonk } = await import('../listmonk');
  const campaign = await listmonk.campaign(draft.engineCampaignId);
  if (!campaign.tags?.includes('newsletter-ab')) return { clicks: null, reason: 'The campaign no longer has the test marker.' };
  if (campaign.metrics.clicks === null || !await listmonk.clickTrackingEnabled()) {
    return { clicks: null, reason: 'Click tracking is disabled or unavailable in Listmonk.' };
  }
  const links = await listmonk.campaignLinks([campaign.id], { startAt: Date.parse(draft.approvedAt), endAt: Date.now() });
  return { clicks: clickTotals(draft.id, links), reason: 'Counts of clicks on tagged links, including repeat visits and scanners. Recipient-level outcomes are unavailable, so no winner is declared.' };
}
