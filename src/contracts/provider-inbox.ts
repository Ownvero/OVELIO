export const inboxKinds = ['messenger', 'voice', 'google'] as const;
export type InboxKind = typeof inboxKinds[number];
export type ProviderLink = { kind: InboxKind; identity: string; synced: string | null; failed: string | null };
export type MessengerThread = {
  id: string; person: string; label: string; contact: number | null; lastInbound: string | null;
  messages: { id: string; body: string; status: 'received' | 'sent' | 'held' | 'rejected'; at: string }[];
};
export type Review = {
  id: string; version: number; draft: string | null; held: boolean; dismissed: boolean;
  data: { author: string; rating: string; comment: string; updateTime: string; reply: string; state: string };
};
export type VoiceCall = {
  callId: string; caller: string; consent: boolean | null; started: string; recording: string | null;
  recorded: number | null; status: string | null; duration: number | null;
};
export type ProviderInbox = {
  blockers: string[]; callback: string | null; links: ProviderLink[]; threads: MessengerThread[]; reviews: Review[]; calls: VoiceCall[];
};
