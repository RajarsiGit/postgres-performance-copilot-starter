CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS database_instances (
  id uuid PRIMARY KEY,
  organization_id uuid REFERENCES organizations(id),
  display_name text,
  engine_version text,
  environment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz
);

CREATE TABLE IF NOT EXISTS telemetry_snapshots (
  id bigserial PRIMARY KEY,
  instance_id uuid NOT NULL,
  collected_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telemetry_instance_time
  ON telemetry_snapshots(instance_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS findings (
  id bigserial PRIMARY KEY,
  instance_id uuid NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now(),
  fingerprint text NOT NULL,
  category text NOT NULL,
  severity text NOT NULL,
  confidence numeric(5,4) NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  evidence jsonb NOT NULL,
  recommendation jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open'
);

CREATE INDEX IF NOT EXISTS idx_findings_instance_detected
  ON findings(instance_id, detected_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_open_finding
  ON findings(instance_id, fingerprint)
  WHERE status = 'open';
