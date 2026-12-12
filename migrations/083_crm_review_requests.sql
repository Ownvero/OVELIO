-- Persist intent before SMTP. The mailer owns the message, outcome and recipient address.
CREATE TABLE crm_review_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_key text NOT NULL UNIQUE,
  contact_id bigint NOT NULL,
  destination text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_review_requests_contact ON crm_review_requests (contact_id, id DESC);
