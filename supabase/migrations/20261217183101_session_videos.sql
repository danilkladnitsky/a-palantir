CREATE TABLE IF NOT EXISTS replay.session_videos(session_id UUID PRIMARY KEY REFERENCES replay.sessions(id),status TEXT NOT NULL DEFAULT 'queued',duration_ms BIGINT NOT NULL,through_seq BIGINT NOT NULL,rendered_ms BIGINT NOT NULL DEFAULT 0,width BIGINT NOT NULL DEFAULT 1280,height BIGINT NOT NULL DEFAULT 800,fps BIGINT NOT NULL DEFAULT 5,parts_json TEXT NOT NULL DEFAULT '[]',object_path TEXT,bytes BIGINT,error_message TEXT,attempts BIGINT NOT NULL DEFAULT 0,next_at BIGINT NOT NULL DEFAULT 0,worker_id TEXT,lease_until BIGINT NOT NULL DEFAULT 0,created_at BIGINT NOT NULL,completed_at BIGINT);
CREATE INDEX videos_worker_queue ON replay.session_videos(status,next_at,lease_until);
ALTER TABLE replay.session_videos ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON replay.session_videos TO replay_backend USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON replay.session_videos TO replay_backend;
REVOKE ALL ON replay.session_videos FROM PUBLIC,anon,authenticated;
-- Local CI PostgreSQL has no Supabase Auth/Storage schemas.
DO $policy$ BEGIN
 IF to_regclass('storage.buckets') IS NOT NULL THEN
  INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('session-videos','session-videos',false,50331648,ARRAY['video/mp4']) ON CONFLICT(id) DO NOTHING;
  EXECUTE $sql$CREATE POLICY replay_video_worker ON storage.objects FOR ALL TO authenticated
   USING(bucket_id='session-videos' AND (select auth.jwt()->'app_metadata'->>'replay_video_worker')='true' AND (storage.foldername(name))[1]='replays')
   WITH CHECK(bucket_id='session-videos' AND (select auth.jwt()->'app_metadata'->>'replay_video_worker')='true' AND (storage.foldername(name))[1]='replays')$sql$;
 END IF;
END $policy$;
