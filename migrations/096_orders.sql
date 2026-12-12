-- One installation owns its portal identities. A matching email alone never links records.
CREATE TABLE rev_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id bigint NOT NULL,
  email text NOT NULL,
  name text NOT NULL,
  code_hash text UNIQUE,
  code_expires timestamptz,
  session_hash text UNIQUE,
  session_expires timestamptz,
  UNIQUE (contact_id, email)
);

-- Published curricula are immutable so that an amendment cannot invalidate an earned certificate.
CREATE TABLE rev_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES rev_products,
  title text NOT NULL,
  days integer NOT NULL CHECK (days BETWEEN 1 AND 3650),
  lessons jsonb NOT NULL CHECK (jsonb_array_length(lessons) BETWEEN 1 AND 50),
  created_by uuid REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, product_id)
);

CREATE TABLE rev_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  member_id uuid NOT NULL REFERENCES rev_members,
  invoice_id uuid NOT NULL UNIQUE REFERENCES rev_invoices,
  product_id uuid NOT NULL REFERENCES rev_products,
  course_id uuid,
  product_name text NOT NULL,
  currency text NOT NULL,
  total numeric(14,2) NOT NULL CHECK(total > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users ON DELETE SET NULL,
  trial_until timestamptz,
  revoked_at timestamptz,
  fulfilled_at timestamptz,
  FOREIGN KEY (course_id, product_id) REFERENCES rev_courses (id, product_id)
);
CREATE INDEX rev_orders_member ON rev_orders (member_id, course_id);
CREATE UNIQUE INDEX rev_orders_single_trial ON rev_orders (member_id, course_id) WHERE trial_until IS NOT NULL;

-- No payment-event cache. A refund, void or access withdrawal takes effect in the same transaction.
CREATE VIEW rev_order_access AS
SELECT o.*, i.number AS invoice_number, i.amount_paid, i.amount_refunded, i.paid_at,
  CASE WHEN o.trial_until IS NOT NULL THEN o.created_at ELSE i.paid_at END AS started_at,
  CASE WHEN i.status = 'paid' THEN i.paid_at + make_interval(days => c.days) ELSE o.trial_until END AS ends_at,
  CASE WHEN o.revoked_at IS NOT NULL THEN 'Revoked'
       WHEN i.status = 'void' THEN 'Void'
       WHEN i.amount_refunded > 0 THEN 'Refunded'
       WHEN i.status = 'paid' AND i.amount_paid >= o.total AND i.currency = o.currency THEN
          CASE WHEN c.id IS NULL THEN CASE WHEN o.fulfilled_at IS NULL THEN 'Ready to fulfil' ELSE 'Fulfilled' END
               WHEN i.paid_at + make_interval(days => c.days) > now() THEN 'Active'
               ELSE 'Expired' END
       WHEN o.trial_until > now() THEN 'Trial'
       ELSE 'Awaiting payment' END AS status
FROM rev_orders o
JOIN rev_invoices i ON i.id = o.invoice_id
LEFT JOIN rev_courses c ON c.id = o.course_id;

CREATE TABLE rev_progress (
  member_id uuid NOT NULL REFERENCES rev_members,
  course_id uuid NOT NULL REFERENCES rev_courses,
  lesson integer NOT NULL CHECK (lesson BETWEEN 0 AND 49),
  attempts integer NOT NULL DEFAULT 1,
  passed_at timestamptz,
  PRIMARY KEY (member_id, course_id, lesson)
);
CREATE TABLE rev_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES rev_members,
  course_id uuid NOT NULL REFERENCES rev_courses,
  issued_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (member_id, course_id)
);

CREATE TABLE rev_stripe_refund_queue (
  intent text PRIMARY KEY,
  charge text NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
