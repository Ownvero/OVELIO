CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX department_name ON departments (lower(trim(name)));

-- One security boundary per person. Changing access never restores delegated authority.
CREATE TABLE department_members (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES departments ON DELETE CASCADE,
  delegate_until timestamptz,
  granted_by uuid REFERENCES users ON DELETE SET NULL
);
CREATE INDEX department_roster ON department_members(department_id);
CREATE FUNCTION department_expire_authority() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE department_members SET delegate_until = NULL, granted_by = NULL
  WHERE user_id = NEW.id OR granted_by = NEW.id;
  RETURN NEW;
END
$$;
CREATE TRIGGER department_expire AFTER UPDATE OF role, disabled_at ON users
  FOR EACH ROW WHEN (NEW.role IS DISTINCT FROM OLD.role OR NEW.disabled_at IS DISTINCT FROM OLD.disabled_at)
  EXECUTE FUNCTION department_expire_authority();
