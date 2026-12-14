-- Delivery data belongs to this installation. A link only opens its owner's personal login shortcut.
CREATE TABLE agency_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users,
  link_id uuid UNIQUE REFERENCES workspace_links ON DELETE SET NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  stage text NOT NULL DEFAULT 'Onboarding' CHECK (stage IN ('Lead','Onboarding','Active','Paused','Offboarding','Archived')),
  health text NOT NULL DEFAULT 'Unrated' CHECK (health IN ('Unrated','Healthy','Watch','Escalated')),
  renewal date,
  objective text NOT NULL DEFAULT '',
  hourly numeric(12,2) NOT NULL DEFAULT 0 CHECK (hourly >= 0),
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX agency_clients_name ON agency_clients(owner_id,lower(name));
CREATE TABLE agency_members (
  client_id uuid NOT NULL REFERENCES agency_clients,
  user_id uuid NOT NULL REFERENCES users,
  access text NOT NULL CHECK (access IN ('employee','contractor')),
  hourly numeric(12,2) NOT NULL CHECK (hourly >= 0),
  PRIMARY KEY (client_id,user_id)
);
CREATE INDEX agency_members_assigned ON agency_members(user_id,client_id);
-- A demotion or reactivation must not restore previously delegated access.
CREATE FUNCTION agency_expire_grants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM agency_members WHERE user_id=NEW.id OR client_id IN (SELECT id FROM agency_clients WHERE owner_id=NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER agency_expire_grants AFTER UPDATE OF disabled_at,role ON users FOR EACH ROW
  WHEN (OLD.disabled_at IS DISTINCT FROM NEW.disabled_at OR OLD.role IS DISTINCT FROM NEW.role)
  EXECUTE FUNCTION agency_expire_grants();
CREATE TABLE agency_capacity (
  owner_id uuid NOT NULL REFERENCES users,
  user_id uuid NOT NULL REFERENCES users,
  minutes integer NOT NULL CHECK (minutes BETWEEN 0 AND 10080),
  PRIMARY KEY (owner_id,user_id)
);
CREATE TABLE agency_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES agency_clients,
  assignee uuid NOT NULL REFERENCES users,
  project text NOT NULL,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('Task','Milestone','Campaign','Deliverable')),
  due date NOT NULL,
  estimate integer NOT NULL CHECK (estimate BETWEEN 0 AND 60000),
  predecessor uuid,
  completed_at timestamptz,
  UNIQUE (client_id,id),
  FOREIGN KEY (client_id,predecessor) REFERENCES agency_tasks(client_id,id)
);
CREATE INDEX agency_tasks_schedule ON agency_tasks(client_id,assignee,due) WHERE completed_at IS NULL;
CREATE TABLE agency_time (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES agency_tasks,
  user_id uuid NOT NULL REFERENCES users,
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  hourly numeric(12,2) NOT NULL CHECK (hourly >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agency_time_task ON agency_time(task_id);
CREATE TABLE agency_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES agency_clients,
  category text NOT NULL CHECK (category IN ('advertising','expense')),
  note text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agency_costs_client ON agency_costs(client_id);
CREATE TABLE agency_invoices (
  invoice_id uuid PRIMARY KEY REFERENCES rev_invoices,
  client_id uuid NOT NULL REFERENCES agency_clients,
  UNIQUE (client_id,invoice_id)
);
CREATE TABLE agency_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  task_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  body text NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  decision text CHECK (decision IN ('Approved','Changes','Withdrawn')),
  feedback text NOT NULL DEFAULT '',
  decided_at timestamptz,
  reviewer uuid REFERENCES rev_members,
  UNIQUE (task_id,version),
  FOREIGN KEY (client_id,task_id) REFERENCES agency_tasks(client_id,id),
  FOREIGN KEY (client_id,invoice_id) REFERENCES agency_invoices(client_id,invoice_id)
);
CREATE UNIQUE INDEX agency_pending_review ON agency_reviews(task_id) WHERE decision IS NULL;
CREATE INDEX agency_review_recipient ON agency_reviews(invoice_id);
