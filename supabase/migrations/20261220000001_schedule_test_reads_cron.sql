-- Schedule automatic daily Day-7 / Day-14 test reads via pg_cron + pg_net.
-- Calls the run-test-read edge function in batch mode using the service role
-- secret stored in Vault (`email_queue_service_role_key` or `service_role_key`).

CREATE OR REPLACE FUNCTION public.dispatch_scheduled_test_reads()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $func$
DECLARE
  v_service_key text;
BEGIN
  SELECT decrypted_secret
    INTO v_service_key
    FROM vault.decrypted_secrets
   WHERE name IN ('service_role_key', 'email_queue_service_role_key')
   ORDER BY CASE name WHEN 'service_role_key' THEN 0 ELSE 1 END
   LIMIT 1;

  IF v_service_key IS NULL OR v_service_key = '' THEN
    RAISE WARNING 'dispatch_scheduled_test_reads: missing service role secret in vault';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://gnvehgdbgcsozaawzgtc.supabase.co/functions/v1/run-test-read',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_key
    ),
    body := jsonb_build_object('scheduled', true)
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'dispatch_scheduled_test_reads: http_post failed: %', SQLERRM;
END;
$func$;

REVOKE ALL ON FUNCTION public.dispatch_scheduled_test_reads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dispatch_scheduled_test_reads() TO service_role;

-- Register daily 09:00 UTC schedule (idempotent).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'daily-test-reads') THEN
    PERFORM cron.unschedule('daily-test-reads');
  END IF;

  PERFORM cron.schedule(
    'daily-test-reads',
    '0 9 * * *',
    $cron$SELECT public.dispatch_scheduled_test_reads()$cron$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'daily-test-reads cron schedule skipped: %', SQLERRM;
END;
$$;

