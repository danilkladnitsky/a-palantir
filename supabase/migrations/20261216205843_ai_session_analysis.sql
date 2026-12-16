-- Persistent AI jobs, current reports, private screenshots and incident delivery outbox.

CREATE TABLE IF NOT EXISTS replay.session_analyses(id TEXT PRIMARY KEY,session_id UUID NOT NULL UNIQUE REFERENCES replay.sessions(id),status TEXT NOT NULL,model TEXT NOT NULL,prompt_version TEXT NOT NULL,analyzed_through_seq BIGINT NOT NULL,generation BIGINT NOT NULL DEFAULT 1,result TEXT,error_message TEXT,input_tokens BIGINT NOT NULL DEFAULT 0,output_tokens BIGINT NOT NULL DEFAULT 0,estimated_cost_usd DOUBLE PRECISION,duration_ms BIGINT NOT NULL DEFAULT 0,created_at BIGINT NOT NULL,completed_at BIGINT,worker_id TEXT,lease_until BIGINT NOT NULL DEFAULT 0,context_json TEXT,parts_json TEXT NOT NULL DEFAULT '[]',completed_parts BIGINT NOT NULL DEFAULT 0,total_parts BIGINT NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS analyses_recent ON replay.session_analyses(created_at DESC);
CREATE TABLE IF NOT EXISTS replay.incidents(id TEXT PRIMARY KEY,session_id UUID NOT NULL REFERENCES replay.sessions(id),analysis_id TEXT NOT NULL REFERENCES replay.session_analyses(id),fingerprint TEXT NOT NULL,generation BIGINT NOT NULL,payload TEXT NOT NULL,occurred_at_ms BIGINT NOT NULL,created_at BIGINT NOT NULL,updated_at BIGINT NOT NULL,active BIGINT NOT NULL DEFAULT 1,notification_status TEXT NOT NULL DEFAULT 'pending',notification_error TEXT,telegram_message_id BIGINT,telegram_document_id BIGINT,screenshot_data TEXT,screenshot_at_ms BIGINT,screenshot_is_fallback BIGINT NOT NULL DEFAULT 0,screenshot_error TEXT,notification_attempts BIGINT NOT NULL DEFAULT 0,notification_lease_until BIGINT NOT NULL DEFAULT 0,notification_next_at BIGINT NOT NULL DEFAULT 0,UNIQUE(session_id,fingerprint));
CREATE INDEX IF NOT EXISTS incidents_recent ON replay.incidents(active,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS incidents_notification ON replay.incidents(active,notification_status,notification_next_at);
CREATE TABLE IF NOT EXISTS replay.telegram_recipients(id TEXT PRIMARY KEY,chat_id TEXT NOT NULL,created_at BIGINT NOT NULL);

ALTER TABLE replay.sessions ADD COLUMN IF NOT EXISTS leave_at_ms bigint;
ALTER TABLE replay.events DROP CONSTRAINT IF EXISTS events_kind_check;
ALTER TABLE replay.events ADD CONSTRAINT events_kind_check CHECK(kind IN ('rrweb','cursor','request_start','request_end','semantic'));
ALTER TABLE replay.session_analyses ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.session_analyses TO replay_backend USING (true) WITH CHECK (true);
GRANT SELECT,INSERT,UPDATE ON replay.session_analyses TO replay_backend;
REVOKE ALL ON replay.session_analyses FROM PUBLIC,anon,authenticated;
ALTER TABLE replay.incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.incidents TO replay_backend USING (true) WITH CHECK (true);
GRANT SELECT,INSERT,UPDATE ON replay.incidents TO replay_backend;
REVOKE ALL ON replay.incidents FROM PUBLIC,anon,authenticated;
ALTER TABLE replay.telegram_recipients ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.telegram_recipients TO replay_backend USING (true) WITH CHECK (true);
GRANT SELECT,INSERT,UPDATE ON replay.telegram_recipients TO replay_backend;
REVOKE ALL ON replay.telegram_recipients FROM PUBLIC,anon,authenticated;
