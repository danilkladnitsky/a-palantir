-- Append-only replay data in a private schema. No anon/authenticated Data API access.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='replay_backend') THEN
    CREATE ROLE replay_backend NOLOGIN;
  END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS replay;
REVOKE ALL ON SCHEMA replay FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA replay TO replay_backend;

CREATE TABLE IF NOT EXISTS replay.sessions (
  id uuid PRIMARY KEY,
  started_at_ms bigint NOT NULL,
  last_seen_at_ms bigint NOT NULL,
  ended_at_ms bigint,
  last_seq bigint NOT NULL DEFAULT 0 CHECK(last_seq>=0),
  duration_ms bigint NOT NULL DEFAULT 0 CHECK(duration_ms>=0),
  write_hash text NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_recent ON replay.sessions(started_at_ms DESC,id DESC);
CREATE TABLE IF NOT EXISTS replay.events (
  session_id uuid NOT NULL REFERENCES replay.sessions(id),
  seq bigint NOT NULL CHECK(seq>0),
  t_ms bigint NOT NULL CHECK(t_ms>=0),
  kind text NOT NULL CHECK(kind IN ('rrweb','cursor','request_start','request_end')),
  payload jsonb NOT NULL,
  PRIMARY KEY(session_id,seq)
);
CREATE TABLE IF NOT EXISTS replay.checkpoints (
  session_id uuid NOT NULL REFERENCES replay.sessions(id),
  start_seq bigint NOT NULL,
  t_ms bigint NOT NULL CHECK(t_ms>=0),
  side_state jsonb NOT NULL,
  PRIMARY KEY(session_id,start_seq)
);
CREATE INDEX IF NOT EXISTS checkpoints_by_time ON replay.checkpoints(session_id,t_ms DESC,start_seq DESC);
CREATE TABLE IF NOT EXISTS replay.admin_sessions(token_hash text PRIMARY KEY,expires_at_ms bigint NOT NULL);
CREATE INDEX IF NOT EXISTS admin_sessions_expiry ON replay.admin_sessions(expires_at_ms);
ALTER TABLE replay.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE replay.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE replay.checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE replay.admin_sessions ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['sessions','events','checkpoints','admin_sessions'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='replay' AND tablename=name AND policyname='backend_access') THEN
      EXECUTE format('CREATE POLICY backend_access ON replay.%I TO replay_backend USING (true) WITH CHECK (true)',name);
    END IF;
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON replay.sessions TO replay_backend;
GRANT SELECT,INSERT ON replay.events,replay.checkpoints TO replay_backend;
GRANT SELECT,INSERT,DELETE ON replay.admin_sessions TO replay_backend;
REVOKE ALL ON ALL TABLES IN SCHEMA replay FROM PUBLIC,anon,authenticated;
COMMENT ON SCHEMA replay IS 'Private session replay persistence. Server authorization is enforced by the API; replay_backend is server-only.';
