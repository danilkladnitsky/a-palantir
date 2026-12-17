CREATE TABLE replay.incident_groups(id TEXT PRIMARY KEY,group_key TEXT NOT NULL UNIQUE,title TEXT NOT NULL,description TEXT NOT NULL,created_at BIGINT NOT NULL);
ALTER TABLE replay.incident_groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.incident_groups TO replay_backend USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON replay.incident_groups TO replay_backend;
REVOKE ALL ON replay.incident_groups FROM PUBLIC,anon,authenticated;
ALTER TABLE replay.incidents ADD COLUMN group_id TEXT REFERENCES replay.incident_groups(id);
CREATE INDEX incidents_group_active ON replay.incidents(group_id,active,occurred_at_ms DESC);
