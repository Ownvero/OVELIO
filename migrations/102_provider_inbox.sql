-- One active connection per kind on an independently installed client. An owner who
-- reconnects to another page, number or location cannot inherit the previous inbox.
CREATE TABLE inbox_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('messenger','voice','google')),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  identity text NOT NULL,
  credentials text,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  synced_at timestamptz,
  sync_failed_at timestamptz,
  UNIQUE(kind, owner_id, identity)
);
CREATE UNIQUE INDEX inbox_connection_current ON inbox_connections(kind) WHERE credentials IS NOT NULL;

CREATE TABLE messenger_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES inbox_connections(id) ON DELETE CASCADE,
  person text NOT NULL,
  label text NOT NULL DEFAULT '',
  contact_id bigint,
  last_inbound timestamptz,
  updated_at timestamptz NOT NULL,
  UNIQUE (connection_id, person),
  UNIQUE (connection_id, id)
);
CREATE INDEX messenger_recent ON messenger_threads(connection_id, updated_at DESC);
CREATE TABLE messenger_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  FOREIGN KEY (connection_id, thread_id) REFERENCES messenger_threads(connection_id, id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('received','held','sent','rejected')),
  remote_id text,
  request_key uuid,
  body text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, remote_id),
  UNIQUE (connection_id, request_key)
);
CREATE UNIQUE INDEX messenger_reservation ON messenger_messages(thread_id) WHERE status='held';
CREATE INDEX messenger_history ON messenger_messages(thread_id, occurred_at DESC);

CREATE TABLE inbox_calls (
  connection_id uuid NOT NULL REFERENCES inbox_connections(id) ON DELETE CASCADE,
  call_id text NOT NULL,
  caller text NOT NULL,
  consent boolean,
  decided_at timestamptz,
  recording_id text,
  recording_seconds integer,
  final_status text,
  duration_seconds integer,
  started_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connection_id,call_id),
  CHECK (recording_id IS NULL OR consent IS TRUE)
);
CREATE INDEX inbox_call_history ON inbox_calls(connection_id, started_at DESC);

CREATE TABLE inbox_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES inbox_connections(id) ON DELETE CASCADE,
  remote_id text NOT NULL,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL,
  version integer NOT NULL DEFAULT 1,
  draft text,
  dismissed boolean NOT NULL DEFAULT false,
  held boolean NOT NULL DEFAULT false,
  UNIQUE (connection_id,remote_id)
);
CREATE INDEX inbox_review_history ON inbox_reviews(connection_id, updated_at DESC);
