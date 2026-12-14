-- The original order row remains position zero, including for existing installations.
-- The issued invoice holds the immutable, ordered quantity, name and price snapshots.
CREATE TABLE rev_order_extra_items (
  order_id uuid NOT NULL REFERENCES rev_orders,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 24),
  product_id uuid NOT NULL REFERENCES rev_products,
  course_id uuid,
  trial_until timestamptz,
  revoked_at timestamptz,
  fulfilled_at timestamptz,
  PRIMARY KEY (order_id, position),
  UNIQUE (order_id, product_id),
  FOREIGN KEY (course_id, product_id) REFERENCES rev_courses (id, product_id),
  CHECK (trial_until IS NULL OR course_id IS NOT NULL)
);
CREATE INDEX rev_order_extra_courses ON rev_order_extra_items (course_id, order_id) WHERE course_id IS NOT NULL;

-- Resolve each entitlement from the whole current invoice, including after refunds.
CREATE VIEW rev_order_item_access AS
SELECT o.id AS order_id, o.member_id, o.number, o.invoice_id, i.number AS invoice_number,
  i.amount_paid, i.amount_refunded, i.paid_at, l.position, l.product_id, l.course_id,
  i.lines -> l.position ->> 'name' AS product_name,
  (i.lines -> l.position ->> 'total')::numeric AS total,
  (i.lines -> l.position ->> 'quantity')::int AS quantity,
  coalesce(round(extract(epoch FROM l.trial_until - o.created_at)/86400)::int, 0) AS trial_days,
  CASE WHEN l.trial_until IS NOT NULL THEN o.created_at ELSE i.paid_at END AS started_at,
  CASE WHEN i.status = 'paid' THEN i.paid_at + make_interval(days => c.days) ELSE l.trial_until END AS ends_at,
  CASE WHEN l.revoked_at IS NOT NULL THEN 'Revoked'
       WHEN i.status = 'void' THEN 'Void'
       WHEN i.amount_refunded > 0 THEN 'Refunded'
       WHEN i.status = 'paid' AND i.amount_paid >= o.total AND i.currency = o.currency THEN
          CASE WHEN c.id IS NULL THEN CASE WHEN l.fulfilled_at IS NULL THEN 'Ready to fulfil' ELSE 'Fulfilled' END
               WHEN i.paid_at + make_interval(days => c.days) > now() THEN 'Active'
               ELSE 'Expired' END
       WHEN l.trial_until > now() THEN 'Trial'
       ELSE 'Awaiting payment' END AS status
FROM rev_orders o JOIN rev_invoices i ON i.id = o.invoice_id
CROSS JOIN LATERAL (
  SELECT 0 AS position, o.product_id, o.course_id, o.trial_until, o.revoked_at, o.fulfilled_at
  UNION ALL
  SELECT position, product_id, course_id, trial_until, revoked_at, fulfilled_at
    FROM rev_order_extra_items WHERE order_id = o.id
) l
LEFT JOIN rev_courses c ON c.id = l.course_id;

-- Preserve the original single-product contract without two sets of access rules.
CREATE OR REPLACE VIEW rev_order_access AS
SELECT o.*, a.invoice_number, a.amount_paid, a.amount_refunded, a.paid_at, a.started_at, a.ends_at, a.status
FROM rev_orders o JOIN rev_order_item_access a ON a.order_id = o.id AND a.position = 0;
