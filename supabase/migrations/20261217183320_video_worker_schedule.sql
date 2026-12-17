-- Durable wake-up for queued or interrupted video segments. No secret is stored in this file.
-- Plain PostgreSQL CI intentionally skips Supabase-only scheduler extensions.
DO $setup$ BEGIN
 IF to_regnamespace('vault') IS NOT NULL THEN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
  PERFORM cron.schedule('replay-video-worker','* * * * *',$job$
   SELECT net.http_post(
    url:='https://a-palantir.vercel.app/api/internal/video/run',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='replay_video_worker_secret' LIMIT 1)),
    body:='{}'::jsonb,timeout_milliseconds:=10000
   ) WHERE EXISTS(SELECT 1 FROM replay.session_videos WHERE attempts<5 AND next_at<=(extract(epoch from now())*1000)::bigint AND (status IN ('queued','failed') OR (status='rendering' AND lease_until<(extract(epoch from now())*1000)::bigint)))
  $job$);
 END IF;
END $setup$;
