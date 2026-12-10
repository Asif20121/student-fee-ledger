CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY,
  code int NOT NULL UNIQUE CHECK (code BETWEEN 1 AND 999),
  name text NOT NULL,
  last_receipt_seq int NOT NULL DEFAULT 0 CHECK (last_receipt_seq BETWEEN 0 AND 9999999),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_branches_name ON branches (lower(name));

CREATE TABLE IF NOT EXISTS programs (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_programs_name ON programs (lower(name));

CREATE TABLE IF NOT EXISTS courses (
  id uuid PRIMARY KEY,
  program_id uuid NOT NULL REFERENCES programs(id),
  name text NOT NULL,
  fee bigint NOT NULL CHECK (fee > 0),
  position int NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_courses_program_name ON courses (program_id, lower(name));

ALTER TABLE programs ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS students (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  mobile text NOT NULL,
  program_id uuid NOT NULL REFERENCES programs(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  discount_percent numeric(5,2) NOT NULL CHECK (discount_percent BETWEEN 0 AND 100),
  total_fee bigint NOT NULL CHECK (total_fee >= 0),
  discount_amount bigint NOT NULL CHECK (discount_amount >= 0),
  total_payable bigint NOT NULL CHECK (total_payable >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_students_mobile_program ON students (mobile, program_id);
CREATE INDEX IF NOT EXISTS ix_students_branch ON students (branch_id);

-- fee/discount snapshot taken at admission; later course fee changes never touch it
CREATE TABLE IF NOT EXISTS enrollments (
  student_id uuid NOT NULL REFERENCES students(id),
  course_id uuid NOT NULL REFERENCES courses(id),
  course_name text NOT NULL,
  fee bigint NOT NULL,
  discount bigint NOT NULL,
  position int NOT NULL DEFAULT 0,
  PRIMARY KEY (student_id, course_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES students(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  receipt_no text NOT NULL UNIQUE CHECK (receipt_no ~ '^[0-9]{10}$'),
  amount bigint NOT NULL CHECK (amount > 0),
  received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  idempotency_key text,
  idempotency_request_hash text
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_payments_idem ON payments (student_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS idempotency_request_hash text;
DROP INDEX IF EXISTS ux_payments_idem;
CREATE UNIQUE INDEX IF NOT EXISTS ux_payments_idem ON payments (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payments_student ON payments (student_id);
CREATE INDEX IF NOT EXISTS ix_payments_branch_received ON payments (branch_id, received_at);

CREATE TABLE IF NOT EXISTS payment_reversals (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL UNIQUE REFERENCES payments(id),
  reason text NOT NULL,
  reversed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS ix_reversals_at ON payment_reversals (reversed_at);

-- payments / reversals / enrollment snapshots are append-only
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed (append-only table)', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

-- created only if missing (never dropped), so no running instance can mutate payments while a new one starts
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_payments_immutable') THEN
    CREATE TRIGGER trg_payments_immutable BEFORE UPDATE OR DELETE ON payments
      FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_reversals_immutable') THEN
    CREATE TRIGGER trg_reversals_immutable BEFORE UPDATE OR DELETE ON payment_reversals
      FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_enrollments_immutable') THEN
    CREATE TRIGGER trg_enrollments_immutable BEFORE UPDATE OR DELETE ON enrollments
      FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
  END IF;
END
$$;
