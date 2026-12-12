-- Provider thread IDs are only unique within a mailbox. Tags do not create
-- assignment rows, so an outbound conversation can still be routed later.
CREATE TABLE crm_mailbox_thread_tags (
  mailbox_id uuid NOT NULL REFERENCES crm_mailboxes (id) ON DELETE CASCADE,
  thread_key text NOT NULL,
  tag_key text NOT NULL CHECK (char_length(tag_key) BETWEEN 1 AND 80),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 40),
  PRIMARY KEY (mailbox_id, thread_key, tag_key)
);
CREATE INDEX crm_mailbox_thread_tags_filter ON crm_mailbox_thread_tags (tag_key, mailbox_id, thread_key);
