import type { NewsletterDraft, NewsletterStep } from '@/contracts/studio';
import type { Tone } from '../ui';

export const stepLabels: Record<NewsletterStep, string> = { design: 'Design', audience: 'Audience & sender', review: 'Review & test', send: 'Schedule & send' };
export const draftStatusLabel: Record<NewsletterDraft['status'], string> = {
  draft: 'Draft', launching: 'Launching', scheduled: 'Scheduled', sending: 'Sending', sent: 'Sent', failed: 'Launch failed', cancelled: 'Cancelled', archived: 'Archived',
};
export const draftStatusTone: Record<NewsletterDraft['status'], Tone> = {
  draft: 'neutral', launching: 'info', scheduled: 'info', sending: 'success', sent: 'success', failed: 'error', cancelled: 'warning', archived: 'neutral',
};
