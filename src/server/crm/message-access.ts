import { mailboxRecordVisible } from '../mailbox-access';
import { recordViewer } from '../record-viewer';
import { documentVisible } from '../revenue/access';
import { activityColumns } from './record-access';
import { requestVisible, viewerSQL } from './record-route';

// A sent email can have a public contact but a restricted deal or document.
// Resolve the source even when the mailer did not create a separate activity.
// The caller selects the messages table under its own name.
export function messageVisible(viewerId = recordViewer()?.id) {
  if (viewerId === undefined) return 'messages.mailbox_id IS NULL';
  return `(${requestVisible({ contactId: 'messages.contact_id' }, viewerId)}
    AND ${mailboxRecordVisible('messages.mailbox_id', viewerSQL(viewerId))}
    AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.message_id=messages.id AND NOT ${requestVisible(activityColumns, viewerId)})
    AND (messages.source NOT LIKE 'quote:%' OR EXISTS (SELECT 1 FROM rev_quotes q
      WHERE 'quote:' || q.id=messages.source AND ${documentVisible('quote', 'q', viewerId)}))
    AND (messages.source NOT LIKE 'invoice:%' OR EXISTS (SELECT 1 FROM rev_invoices i
      WHERE 'invoice:' || i.id=messages.source AND ${documentVisible('invoice', 'i', viewerId)}))
    AND NOT EXISTS (SELECT 1 FROM crm_sequence_step_runs step JOIN crm_sequence_enrolments e ON e.id=step.enrolment_id
      WHERE step.message_id=messages.id AND NOT ${requestVisible({ contactId: 'e.contact_id', dealId: 'e.deal_id' }, viewerId)}))`;
}
