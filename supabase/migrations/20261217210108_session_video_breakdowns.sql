CREATE TABLE IF NOT EXISTS replay.session_breakdowns(session_id UUID PRIMARY KEY REFERENCES replay.sessions(id),status TEXT NOT NULL DEFAULT 'queued',duration_ms BIGINT NOT NULL,through_seq BIGINT NOT NULL,rendered_ms BIGINT NOT NULL DEFAULT 0,width BIGINT NOT NULL DEFAULT 1280,height BIGINT NOT NULL DEFAULT 800,fps BIGINT NOT NULL DEFAULT 5,parts_json TEXT NOT NULL DEFAULT '[]',object_path TEXT,bytes BIGINT,error_message TEXT,attempts BIGINT NOT NULL DEFAULT 0,next_at BIGINT NOT NULL DEFAULT 0,worker_id TEXT,lease_until BIGINT NOT NULL DEFAULT 0,created_at BIGINT NOT NULL,completed_at BIGINT);
CREATE INDEX breakdowns_worker_queue ON replay.session_breakdowns(status,next_at,lease_until);
ALTER TABLE replay.session_breakdowns ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.session_breakdowns TO replay_backend USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON replay.session_breakdowns TO replay_backend;
REVOKE ALL ON replay.session_breakdowns FROM PUBLIC,anon,authenticated;
ALTER TABLE replay.session_breakdowns ADD COLUMN generation BIGINT NOT NULL DEFAULT 0, ADD COLUMN plan_json TEXT, ADD COLUMN source_path TEXT, ADD COLUMN plan_worker TEXT, ADD COLUMN plan_lease BIGINT NOT NULL DEFAULT 0;
