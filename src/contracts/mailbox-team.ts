export const inboxTeamStatuses = ['open', 'pending', 'resolved'] as const;
export type InboxTeamStatus = typeof inboxTeamStatuses[number];
export const inboxTeamStatusLabels: Record<InboxTeamStatus, string> = { open: 'Open', pending: 'Pending', resolved: 'Resolved' };

export type InboxAssignee = { id: string; name: string };
export type InboxTeamNote = { id: string; authorName: string; body: string; createdAt: string };

export const maxConversationTags = 12;
export const maxConversationTagLength = 40;
export const conversationTagLabel = (text: string) => text.normalize('NFKC').trim().replace(/\p{Zs}+/gu, ' ');
export const conversationTagKey = (text: string) => conversationTagLabel(text).toLowerCase();
export const printableConversationTag = (label: string) => !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(label);
export type InboxTagChange = { action: 'add' | 'remove'; label: string };

export type InboxTeam = {
  status: InboxTeamStatus;
  assignee: InboxAssignee | null;
  canAssign: boolean;
  canChangeStatus: boolean;
  tags: string[];
  canEditTags: boolean;
  assignmentOptions: InboxAssignee[];
  notes: InboxTeamNote[];
};

export type InboxTeamPatch = { status?: InboxTeamStatus; assigneeId?: string | null; tag?: InboxTagChange };
export type SavedReplyInput = { title: string; body: string };
export type SavedReply = SavedReplyInput & { id: string; updatedAt: string };
