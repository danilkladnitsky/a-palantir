
CREATE TABLE IF NOT EXISTS replay.session_search_documents(session_id UUID PRIMARY KEY REFERENCES replay.sessions(id),generation BIGINT NOT NULL,title TEXT NOT NULL,description TEXT NOT NULL,document_text TEXT NOT NULL,embedding_json TEXT NOT NULL,embedding_model TEXT NOT NULL,ring_tags TEXT NOT NULL,has_error BIGINT NOT NULL,incident_count BIGINT NOT NULL,indexed_at BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS replay.search_chats(id TEXT PRIMARY KEY,title TEXT NOT NULL,created_at BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS replay.search_messages(id TEXT PRIMARY KEY,chat_id TEXT NOT NULL REFERENCES replay.search_chats(id),role TEXT NOT NULL,content TEXT NOT NULL,status TEXT NOT NULL,results_json TEXT NOT NULL DEFAULT '[]',error_message TEXT,worker_id TEXT,lease_until BIGINT NOT NULL DEFAULT 0,created_at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS search_messages_chat ON replay.search_messages(chat_id,created_at,id);

DO $vector$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_available_extensions WHERE name='vector') THEN
  CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
  ALTER TABLE replay.session_search_documents ADD COLUMN embedding extensions.vector(1536);
  CREATE INDEX visit_search_vector ON replay.session_search_documents USING hnsw(embedding extensions.vector_cosine_ops);
 ELSE
  -- Vanilla PostgreSQL in CI has no pgvector; production Supabase does.
  ALTER TABLE replay.session_search_documents ADD COLUMN embedding TEXT;
 END IF;
END $vector$;
ALTER TABLE replay.session_search_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.session_search_documents TO replay_backend USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON replay.session_search_documents TO replay_backend;
REVOKE ALL ON replay.session_search_documents FROM PUBLIC,anon,authenticated;
ALTER TABLE replay.search_chats ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.search_chats TO replay_backend USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON replay.search_chats TO replay_backend;
REVOKE ALL ON replay.search_chats FROM PUBLIC,anon,authenticated;
ALTER TABLE replay.search_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.search_messages TO replay_backend USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON replay.search_messages TO replay_backend;
REVOKE ALL ON replay.search_messages FROM PUBLIC,anon,authenticated;
