import { recordVisible } from './record-access';

// Notes, tags, response totals and the shared thread key can reveal other
// participants. Hide the entire thread if any linked contact is out of scope.
// Only interpolate SQL expressions from the caller.
export function visibleParticipants(viewer: string, box = 'mm.mailbox_id',
  thread = "coalesce(nullif(mm.thread_id,''),mm.provider_message_id)") {
  return `NOT EXISTS (
    SELECT 1 FROM crm_mailbox_messages participant
    WHERE participant.mailbox_id=${box}
      AND coalesce(nullif(participant.thread_id,''),participant.provider_message_id)=${thread}
      AND participant.contact_id IS NOT NULL
      AND NOT ${recordVisible(viewer, {contactId:'participant.contact_id'})}
  )`;
}
