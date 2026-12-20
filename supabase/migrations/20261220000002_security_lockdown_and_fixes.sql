-- =============================================================================
-- Security lockdown, billing RLS guards, RPC search_path hardening,
-- test_reads unique constraint fix (fixes PostgREST 42P10), and canonical
-- Supabase project URL unification (gnvehgdbgcsozaawzgtc).
-- =============================================================================

-- ── 1. Lock down SECURITY DEFINER RPCs (service_role only) ───────────────────

-- Ensure search_path is pinned on merge_* RPCs.
ALTER FUNCTION public.merge_platform_post_id(uuid, text, text, text, timestamptz)
  SET search_path TO 'public';
ALTER FUNCTION public.merge_zernio_post_id(uuid, text, timestamptz)
  SET search_path TO 'public';
ALTER FUNCTION public.merge_enhanced_foundation(uuid, text)
  SET search_path TO 'public';

-- Revoke default PUBLIC / anon / authenticated EXECUTE on internal RPCs.
REVOKE ALL ON FUNCTION public.merge_platform_post_id(uuid, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_platform_post_id(uuid, text, text, text, timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION public.merge_zernio_post_id(uuid, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_zernio_post_id(uuid, text, timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION public.merge_enhanced_foundation(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_enhanced_foundation(uuid, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.enqueue_generation_job(text, uuid, uuid, uuid, uuid, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_generation_job(text, uuid, uuid, uuid, uuid, text, text, text, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.fail_generation_job(uuid, text, int)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_generation_job(uuid, text, int)
  TO service_role;

-- Drop legacy 6-arg overload if present; lock down 7-arg overload.
DROP FUNCTION IF EXISTS public.complete_generation_job(uuid, uuid, text, int, int, int);

REVOKE ALL ON FUNCTION public.complete_generation_job(uuid, uuid, text, int, int, int, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_generation_job(uuid, uuid, text, int, int, int, numeric)
  TO service_role;

-- primary_brand_for leaks another user's brand_id when callable with arbitrary p_user_id.
REVOKE ALL ON FUNCTION public.primary_brand_for(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.primary_brand_for(uuid)
  TO service_role;

-- ── 2. Prevent self-service billing upgrades on public.accounts ──────────────

CREATE OR REPLACE FUNCTION public.prevent_account_billing_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_is_admin boolean := false;
BEGIN
  IF auth.role() = 'service_role' OR current_user = 'postgres' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT COALESCE(is_admin, false) INTO v_is_admin
    FROM public.profiles
    WHERE id = auth.uid();
  END IF;

  IF v_is_admin THEN
    RETURN NEW;
  END IF;

  IF NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
     OR NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id
     OR NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id
     OR NEW.current_period_end IS DISTINCT FROM OLD.current_period_end
  THEN
    RAISE EXCEPTION 'Billing fields cannot be modified directly by users';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_account_billing_escalation ON public.accounts;
CREATE TRIGGER trg_prevent_account_billing_escalation
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_account_billing_escalation();

-- ── 3. Prevent self-service paywall bypass on public.test_ideas ──────────────

CREATE OR REPLACE FUNCTION public.prevent_test_ideas_paywall_bypass()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.role() IN ('service_role') OR current_user = 'postgres' THEN
    RETURN NEW;
  END IF;

  IF NEW.is_paid IS DISTINCT FROM OLD.is_paid THEN
    RAISE EXCEPTION 'is_paid cannot be modified directly by users';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_test_ideas_paywall_bypass ON public.test_ideas;
CREATE TRIGGER trg_prevent_test_ideas_paywall_bypass
  BEFORE UPDATE ON public.test_ideas
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_test_ideas_paywall_bypass();

-- ── 4. Verify brands.account_id ownership on INSERT / UPDATE ─────────────────

DROP POLICY IF EXISTS "owner can insert own brands" ON public.brands;
CREATE POLICY "owner can insert own brands" ON public.brands
  FOR INSERT
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.accounts a
      WHERE a.id = account_id AND a.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "owner can update own brands" ON public.brands;
CREATE POLICY "owner can update own brands" ON public.brands
  FOR UPDATE
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.accounts a
      WHERE a.id = account_id AND a.owner_id = auth.uid()
    )
  );

-- ── 5. Fix profiles privilege-escalation trigger (allow service_role/admin) ──

CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_is_admin boolean := false;
BEGIN
  IF auth.role() = 'service_role' OR current_user = 'postgres' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT COALESCE(is_admin, false) INTO v_is_admin
    FROM public.profiles
    WHERE id = auth.uid();
  END IF;

  IF v_is_admin THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_admin := false;
    NEW.plan := 'clarity';
    NEW.subscription_status := 'inactive';
    NEW.stripe_customer_id := NULL;
    NEW.stripe_subscription_id := NULL;
    NEW.current_period_end := NULL;
    RETURN NEW;
  END IF;

  NEW.is_admin := OLD.is_admin;
  NEW.plan := OLD.plan;
  NEW.subscription_status := OLD.subscription_status;
  NEW.stripe_customer_id := OLD.stripe_customer_id;
  NEW.stripe_subscription_id := OLD.stripe_subscription_id;
  NEW.current_period_end := OLD.current_period_end;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_profile_privilege_escalation_trg ON public.profiles;
DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- ── 6. Fix test_reads partial unique index (fixes PostgREST 42P10 on upsert) ─

DROP INDEX IF EXISTS public.uq_test_reads_post_day;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_test_reads_post_day_constraint'
  ) THEN
    ALTER TABLE public.test_reads
      ADD CONSTRAINT uq_test_reads_post_day_constraint UNIQUE (post_id, read_day);
  END IF;
END;
$$;

-- ── 7. FORCE ROW LEVEL SECURITY on remaining tables ──────────────────────────

ALTER TABLE public.test_reads FORCE ROW LEVEL SECURITY;
ALTER TABLE public.learning_records FORCE ROW LEVEL SECURITY;
ALTER TABLE public.brand_kit_shares FORCE ROW LEVEL SECURITY;

-- ── 8. Unify generation_queue_dispatch URL to canonical gnvehgdbgcsozaawzgtc ─

CREATE OR REPLACE FUNCTION private.generation_queue_dispatch()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_job          record;
  v_function_url text := 'https://gnvehgdbgcsozaawzgtc.supabase.co/functions/v1/execute-generation-job';
  v_service_key  text;
  v_stuck_cutoff timestamptz;
BEGIN
  BEGIN
    SELECT decrypted_secret
      INTO v_service_key
      FROM vault.decrypted_secrets
     WHERE name IN ('service_role_key', 'email_queue_service_role_key')
     ORDER BY CASE name WHEN 'service_role_key' THEN 0 ELSE 1 END
     LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'generation_queue_dispatch: vault secret missing — skipping dispatch';
    RETURN;
  END;

  IF v_service_key IS NULL OR v_service_key = '' THEN
    RAISE WARNING 'generation_queue_dispatch: vault secret is null — skipping dispatch';
    RETURN;
  END IF;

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
      PERFORM net.http_post(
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

REVOKE ALL ON FUNCTION private.generation_queue_dispatch() FROM PUBLIC, anon, authenticated;
