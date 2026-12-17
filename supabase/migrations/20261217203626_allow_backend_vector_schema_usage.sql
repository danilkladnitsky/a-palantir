-- The backend casts embeddings and calls pgvector operators in this schema.
-- Table grants do not imply schema USAGE. No CREATE or public API access is granted.
DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    GRANT USAGE ON SCHEMA extensions TO replay_backend;
  END IF;
END
$grant$;
