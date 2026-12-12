-- Customers explicitly attribute a pending order to a named programme. There are no tracking cookies.
CREATE TABLE rev_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  contact_id bigint NOT NULL,
  email text NOT NULL,
  percent numeric(5,2) NOT NULL CHECK(percent > 0 AND percent <= 100),
  days integer NOT NULL CHECK(days BETWEEN 1 AND 365),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users ON DELETE SET NULL,
  stopped_at timestamptz
);

CREATE TABLE rev_referrals (
  order_id uuid PRIMARY KEY REFERENCES rev_orders,
  partner_id uuid NOT NULL REFERENCES rev_partners,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  decimals integer NOT NULL CHECK(decimals IN (0,2)),
  approved_amount numeric(14,2),
  approved_by uuid REFERENCES users ON DELETE SET NULL,
  approved_at timestamptz
);
CREATE INDEX rev_referrals_partner ON rev_referrals(partner_id,accepted_at DESC);

-- A recorded bank transfer never disappears when the commission falls after a refund.
CREATE TABLE rev_partner_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES rev_referrals,
  reference text NOT NULL UNIQUE,
  amount numeric(14,2) NOT NULL CHECK(amount <> 0),
  recorded_by uuid REFERENCES users ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rev_transfers_order ON rev_partner_transfers(order_id, recorded_at DESC);

CREATE VIEW rev_commissions AS
SELECT r.order_id, r.partner_id, r.accepted_at, r.expires_at, r.approved_amount, r.approved_by, r.approved_at,
  p.email, p.title, p.percent, o.number, o.invoice_id, o.currency,
  CASE WHEN i.status = 'paid' AND i.paid_at BETWEEN r.accepted_at AND r.expires_at
    THEN round(greatest(o.total - i.amount_refunded, 0) * p.percent / 100, r.decimals)
    ELSE 0 END AS earned,
  coalesce((SELECT sum(amount) FROM rev_partner_transfers t WHERE t.order_id = r.order_id), 0) AS paid
FROM rev_referrals r JOIN rev_partners p ON p.id = r.partner_id
JOIN rev_orders o ON o.id = r.order_id JOIN rev_invoices i ON i.id = o.invoice_id;
