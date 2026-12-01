-- Fix: synthesis_status column default was 'pending' which caused every new
-- discovery_sessions row to show a false timeout screen on the Strategy page
-- before the user had answered any Discovery questions.
-- Correct default is NULL — only set to 'pending' when synthesis is explicitly requested.

ALTER TABLE public.discovery_sessions
  ALTER COLUMN synthesis_status DROP DEFAULT;

-- Reset sessions with no messages (never started Discovery) that are stuck pending/in_progress.
UPDATE public.discovery_sessions
  SET synthesis_status = NULL
 WHERE (synthesis_status = 'pending' OR synthesis_status = 'in_progress')
   AND (messages IS NULL OR messages::text = '[]' OR messages::text = 'null')
   AND NOT EXISTS (
     SELECT 1 FROM public.strategies s
      WHERE s.user_id = discovery_sessions.user_id
   );

-- Reset old stuck sessions that have messages but haven't been touched in 24+ hours
-- and have no completed strategy. These are abandoned runs that will never complete.
UPDATE public.discovery_sessions
  SET synthesis_status = 'failed',
      synthesis_last_error = 'Reset by migration: stuck for >24h with no strategy'
 WHERE (synthesis_status = 'pending' OR synthesis_status = 'in_progress')
   AND updated_at < NOW() - INTERVAL '24 hours'
   AND NOT EXISTS (
     SELECT 1 FROM public.strategies s
      WHERE s.user_id = discovery_sessions.user_id
   );
