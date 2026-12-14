import { recordVisible } from './record-access';

// Notes, tags, response totals and the shared thread key can reveal other
// participants. Hide the entire thread if any linked contact is out of scope.
// Only interpolate SQL expressions from the caller.
const participantKey = "coalesce(nullif(participant.thread_id,''),participant.provider_message_id)";

export function restrictedThreads(viewer: string, box: string, thread?: string) {
  return `SELECT ${participantKey} AS thread_key FROM crm_mailbox_messages participant
    LEFT JOIN messages sent ON participant.direction='outbound' AND sent.mailbox_id=participant.mailbox_id
      AND sent.provider_message_id=participant.provider_message_id AND sent.status='sent'
    WHERE participant.mailbox_id=${box}
      ${thread ? 'AND ' + participantKey + '=' + thread : ''}
      AND ((participant.contact_id IS NOT NULL AND NOT ${recordVisible(viewer, {contactId:'participant.contact_id'})})
        OR (sent.contact_id IS NOT NULL AND sent.contact_id IS DISTINCT FROM participant.contact_id
          AND NOT ${recordVisible(viewer, {contactId:'sent.contact_id'})}))`;
}

export function visibleParticipants(viewer: string) {
  return `NOT EXISTS (${restrictedThreads(viewer, 'mm.mailbox_id', "coalesce(nullif(mm.thread_id,''),mm.provider_message_id)")})`;
}
