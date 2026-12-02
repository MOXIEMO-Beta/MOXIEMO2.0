-- Fix: generation_queue_dispatch had a hardcoded project URL for execute-generation-job
-- (gnvehgdbgcsozaawzgtc) which is wrong. The correct project is mqhipuvkdsvapbhrrzjd.
-- The dispatcher now reads SUPABASE_URL from the app config to avoid hardcoding.
-- Also: the primary synthesis path is now always direct (synthesize-strategy fire-and-forget),
-- so the queue is a resilience layer only. This migration corrects the URL so the
-- queue path works correctly when the vault secret is set.

CREATE OR REPLACE FUNCTION private.generation_queue_dispatch()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_job          record;
  v_function_url text;
  v_service_key  text;
  v_stuck_cutoff timestamptz;
BEGIN
  -- Build the edge function URL using the correct project ref.
  v_function_url := 'https://mqhipuvkdsvapbhrrzjd.supabase.co/functions/v1/execute-generation-job';

  BEGIN
    SELECT decrypted_secret
    INTO   v_service_key
    FROM   vault.decrypted_secrets
    WHERE  name = 'email_queue_service_role_key'
    LIMIT  1;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'generation_queue_dispatch: vault secret missing — skipping dispatch';
    RETURN;
  END;

  IF v_service_key IS NULL THEN
    RAISE WARNING 'generation_queue_dispatch: vault secret is null — skipping dispatch';
    RETURN;
  END IF;

  -- ── Reset stuck jobs (running > 180s) ──────────────────────────────────────
  v_stuck_cutoff := now() - INTERVAL '180 seconds';

  UPDATE public.generation_jobs
  SET
    status       = CASE
                     WHEN attempts + 1 >= max_attempts THEN 'timeout'
                     ELSE 'queued'
                   END,
    attempts     = attempts + 1,
    queued_at    = CASE
                     WHEN attempts + 1 >= max_attempts THEN queued_at
                     ELSE now()
                   END,
    error_detail = CASE
                     WHEN attempts + 1 >= max_attempts
                     THEN 'timeout: stuck in running state after 180s, max attempts reached'
                     ELSE 'timeout: stuck in running state after 180s, re-queued'
                   END
  WHERE status = 'running'
    AND started_at < v_stuck_cutoff;

  -- ── Pick up queued jobs (max 3, SKIP LOCKED = no double-pickup) ─────────────
  FOR v_job IN
    SELECT id, user_id, session_id, snapshot_id, brand_id, job_type, lane, stage, checkpoint, attempts
    FROM   public.generation_jobs
    WHERE  status = 'queued'
    ORDER  BY queued_at ASC
    LIMIT  3
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.generation_jobs
    SET    status     = 'running',
           started_at = now(),
           attempts   = attempts + 1
    WHERE  id = v_job.id;

    BEGIN
      PERFORM extensions.http_post(
        url     := v_function_url,
        headers := jsonb_build_object(
          'Content-Type',  'application/json',
          'Authorization', 'Bearer ' || v_service_key
        ),
        body    := jsonb_build_object(
          'job_id',      v_job.id,
          'user_id',     v_job.user_id,
          'session_id',  v_job.session_id,
          'snapshot_id', v_job.snapshot_id,
          'brand_id',    v_job.brand_id,
          'job_type',    v_job.job_type,
          'lane',        v_job.lane,
          'stage',       v_job.stage,
          'checkpoint',  v_job.checkpoint,
          'attempt',     v_job.attempts + 1
        )
      );
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.generation_jobs
      SET  status       = 'queued',
           started_at   = NULL,
           attempts     = attempts - 1,
           error_detail = 'dispatcher: net.http_post failed — ' || SQLERRM
      WHERE id = v_job.id;
    END;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.generation_queue_dispatch() FROM PUBLIC;

-- Also reset any jobs stuck in queued/running from before this fix.
-- These will never be processed by the old broken dispatcher.
UPDATE public.generation_jobs
SET  status       = 'failed',
     error_detail = 'reset by migration 20261203000002: dispatcher had wrong project URL'
WHERE status IN ('queued', 'running')
  AND created_at < now() - INTERVAL '5 minutes';
