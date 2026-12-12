-- One moderated discussion space per immutable course.
CREATE TABLE rev_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES rev_courses,
  member_id uuid NOT NULL REFERENCES rev_members,
  parent_id uuid,
  request_id uuid NOT NULL,
  alias text NOT NULL,
  bio text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','published','hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  moderated_at timestamptz,
  moderated_by uuid REFERENCES users ON DELETE SET NULL,
  UNIQUE(member_id,request_id),
  UNIQUE(id,course_id),
  FOREIGN KEY(parent_id,course_id) REFERENCES rev_posts(id,course_id)
);
CREATE INDEX rev_posts_moderation ON rev_posts (status, created_at);
CREATE INDEX rev_posts_course ON rev_posts (course_id, parent_id, moderated_at DESC);
CREATE INDEX rev_posts_author ON rev_posts (member_id, course_id, created_at DESC);

-- The most recent invoice session alone is insufficient for a late webhook.
CREATE TABLE rev_checkout_sessions (
  id text PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES rev_invoices,
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  settled_at timestamptz,
  url text NOT NULL
);
CREATE INDEX rev_checkout_outstanding ON rev_checkout_sessions(invoice_id, expires_at) WHERE settled_at IS NULL;
