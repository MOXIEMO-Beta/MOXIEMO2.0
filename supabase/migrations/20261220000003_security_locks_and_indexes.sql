-- =============================================================================
-- Database Security Hardening, TOCTOU Locks & Hot FK Indexes
-- =============================================================================

-- ── 1. Close wave1_invites public SELECT leak ────────────────────────────────
DROP POLICY IF EXISTS "anyone can read wave1_invites" ON public.wave1_invites;
DROP POLICY IF EXISTS "public_select_wave1_invites" ON public.wave1_invites;
DROP POLICY IF EXISTS "wave1_invites_select_policy" ON public.wave1_invites;
DROP POLICY IF EXISTS "read_wave1_invites" ON public.wave1_invites;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'wave1_invites'
      AND cmd = 'SELECT'
      AND qual = 'true'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.wave1_invites', pol.policyname);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "admin read wave1_invites" ON public.wave1_invites;
CREATE POLICY "admin read wave1_invites" ON public.wave1_invites
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = true
    )
  );

-- ── 2. Lock down admin_cost_summary view ─────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'admin_cost_summary'
  ) THEN
    EXECUTE 'ALTER VIEW public.admin_cost_summary SET (security_invoker = true)';
    EXECUTE 'REVOKE ALL ON public.admin_cost_summary FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT SELECT ON public.admin_cost_summary TO service_role';
  END IF;
END $$;

-- ── 3. Scope sync_content_item_from_social_post trigger by user_id ───────────
CREATE OR REPLACE FUNCTION public.sync_content_item_from_social_post()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.source_content_item_id IS NOT NULL
     AND NEW.status IN ('published', 'publishing', 'failed')
     AND (OLD IS NULL OR OLD.status IS DISTINCT FROM NEW.status)
  THEN
    UPDATE public.content_items
    SET
      status       = NEW.status,
      published_at = CASE WHEN NEW.status = 'published' THEN NEW.published_at ELSE published_at END
    WHERE id = NEW.source_content_item_id
      AND user_id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$$;

-- ── 4. Stop reserve_spot from overwriting existing reservations ──────────────
CREATE OR REPLACE FUNCTION public.reserve_spot(
  p_email          text,
  p_business_type  text DEFAULT NULL,
  p_goal           text DEFAULT NULL,
  p_session_picked text DEFAULT NULL,
  p_session_time   text DEFAULT NULL,
  p_visitor_id     text DEFAULT NULL,
  p_utm_source     text DEFAULT NULL,
  p_utm_medium     text DEFAULT NULL,
  p_utm_campaign   text DEFAULT NULL,
  p_utm_content    text DEFAULT NULL,
  p_utm_term       text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.reservations (
    email, business_type, goal, session_picked, session_time, visitor_id,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term
  ) VALUES (
    lower(p_email), p_business_type, p_goal, p_session_picked, p_session_time, p_visitor_id,
    p_utm_source, p_utm_medium, p_utm_campaign, p_utm_content, p_utm_term
  )
  ON CONFLICT (lower(email)) DO NOTHING
  RETURNING id INTO v_id;

  -- Return NULL on duplicate (caller treats existing reservation gracefully without leaking/overwriting PII).
  RETURN v_id;
END;
$$;

-- Public aggregate-only seat count RPC (zero PII exposed) for Pricing page.
CREATE OR REPLACE FUNCTION public.get_reservations_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COUNT(*)::integer FROM public.reservations;
$$;

REVOKE ALL ON FUNCTION public.get_reservations_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_reservations_count() TO anon, authenticated, service_role;

-- ── 5. Fix TOCTOU races on plan/usage limits (FOR UPDATE + advisory locks) ───
CREATE OR REPLACE FUNCTION public.consume_generation(
  p_platform text,
  p_campaign_id uuid,
  p_preview text,
  p_dry_run boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_plan text;
  v_limit int;
  v_used int := 0;
  v_unlimited boolean := false;
  v_reset_date timestamptz;
  v_last_reset timestamptz;
  v_month text;
  v_row_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'error', 'unauthorized');
  END IF;

  -- Serialize concurrent consumption per user to eliminate TOCTOU cap bypass.
  PERFORM pg_advisory_xact_lock(hashtextextended('consume_generation:' || v_user::text, 0));

  SELECT COALESCE(a.plan, p.plan, 'clarity') INTO v_plan
    FROM public.profiles p
    LEFT JOIN public.accounts a ON a.owner_id = p.id
    WHERE p.id = v_user;
  IF v_plan IS NULL THEN v_plan := 'clarity'; END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user AND is_admin = true) THEN
    v_unlimited := true;
    v_limit := NULL;
  ELSE
    v_limit := CASE v_plan
      WHEN 'clarity'  THEN 25
      WHEN 'momentum' THEN 50
      ELSE 25
    END;
    v_unlimited := false;
  END IF;

  SELECT id, month, generations_used, last_reset, reset_date
    INTO v_row_id, v_month, v_used, v_last_reset, v_reset_date
    FROM public.usage_tracking
    WHERE user_id = v_user
    ORDER BY last_reset DESC NULLS LAST
    LIMIT 1
    FOR UPDATE;

  IF v_row_id IS NULL THEN
    v_month := to_char((now() AT TIME ZONE 'UTC'), 'YYYY-MM');
    v_last_reset := now();
    v_reset_date := now() + interval '30 days';
    INSERT INTO public.usage_tracking (user_id, month, generations_used, last_reset, reset_date)
    VALUES (v_user, v_month, 0, v_last_reset, v_reset_date)
    ON CONFLICT (user_id, month) DO UPDATE
      SET last_reset = EXCLUDED.last_reset,
          reset_date = EXCLUDED.reset_date
    RETURNING id, generations_used INTO v_row_id, v_used;
  END IF;

  IF v_reset_date IS NULL THEN
    v_reset_date := COALESCE(v_last_reset, now()) + interval '30 days';
    UPDATE public.usage_tracking
      SET reset_date = v_reset_date
      WHERE id = v_row_id;
  END IF;

  IF now() >= v_reset_date THEN
    WHILE now() >= v_reset_date LOOP
      v_reset_date := v_reset_date + interval '30 days';
    END LOOP;
    v_last_reset := now();
    v_month := to_char((v_last_reset AT TIME ZONE 'UTC'), 'YYYY-MM');

    BEGIN
      UPDATE public.usage_tracking
        SET generations_used = 0,
            last_reset = v_last_reset,
            reset_date = v_reset_date,
            month = v_month
        WHERE id = v_row_id;
    EXCEPTION WHEN unique_violation THEN
      UPDATE public.usage_tracking
        SET generations_used = 0,
            last_reset = v_last_reset,
            reset_date = v_reset_date
        WHERE id = v_row_id
        RETURNING month INTO v_month;
    END;
    v_used := 0;
  END IF;

  IF NOT v_unlimited AND v_used >= v_limit THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'error', 'limit_reached',
      'plan', v_plan,
      'used', v_used,
      'limit', v_limit,
      'month', v_month,
      'reset_date', v_reset_date
    );
  END IF;

  IF p_dry_run THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'plan', v_plan,
      'used', v_used,
      'limit', v_limit,
      'month', v_month,
      'reset_date', v_reset_date
    );
  END IF;

  UPDATE public.usage_tracking
    SET generations_used = generations_used + 1
    WHERE id = v_row_id
    RETURNING generations_used INTO v_used;

  INSERT INTO public.generation_history (user_id, platform, campaign_id, content_preview)
  VALUES (v_user, p_platform, p_campaign_id, LEFT(COALESCE(p_preview, ''), 100));

  RETURN jsonb_build_object(
    'allowed', true,
    'plan', v_plan,
    'used', v_used,
    'limit', v_limit,
    'month', v_month,
    'reset_date', v_reset_date
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_brand_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_account_id uuid;
  v_plan       text;
  v_limit      int;
  v_count      int;
BEGIN
  v_account_id := NEW.account_id;

  -- Row lock serializes concurrent brand inserts on the same account.
  SELECT COALESCE(plan, 'clarity') INTO v_plan
    FROM public.accounts
    WHERE id = v_account_id
    FOR UPDATE;

  v_limit := CASE v_plan
    WHEN 'momentum' THEN 2
    ELSE 1
  END;

  IF EXISTS (
    SELECT 1 FROM public.accounts a
    JOIN public.profiles p ON p.id = a.owner_id
    WHERE a.id = v_account_id AND p.is_admin = true
  ) THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO v_count
    FROM public.brands WHERE account_id = v_account_id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'brand_limit_reached: % plan allows % brand(s)', v_plan, v_limit;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_social_account_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user   uuid;
  v_plan   text;
  v_limit  int;
  v_count  int;
BEGIN
  v_user := NEW.user_id;

  -- Serialize concurrent social connection inserts per user.
  PERFORM pg_advisory_xact_lock(hashtextextended('social_account_limit:' || v_user::text, 0));

  SELECT COALESCE(a.plan, 'clarity') INTO v_plan
    FROM public.profiles p
    LEFT JOIN public.accounts a ON a.owner_id = p.id
    WHERE p.id = v_user;

  v_limit := CASE v_plan
    WHEN 'momentum' THEN 6
    ELSE 3
  END;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user AND is_admin = true) THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO v_count
    FROM public.social_connections WHERE user_id = v_user;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'social_account_limit_reached: % plan allows % social account(s)', v_plan, v_limit;
  END IF;

  RETURN NEW;
END;
$$;

-- ── 6. Missing hot FK & query indexes ────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_generation_jobs_brand_id ON public.generation_jobs (brand_id);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_session_id ON public.generation_jobs (session_id);
CREATE INDEX IF NOT EXISTS idx_content_months_user_id ON public.content_months (user_id);
CREATE INDEX IF NOT EXISTS idx_content_months_plan_month_id ON public.content_months (plan_month_id);
CREATE INDEX IF NOT EXISTS idx_plan_months_user_id ON public.plan_months (user_id);
CREATE INDEX IF NOT EXISTS idx_test_ideas_user_id ON public.test_ideas (user_id);
CREATE INDEX IF NOT EXISTS idx_activation_events_user_id ON public.activation_events (user_id);
CREATE INDEX IF NOT EXISTS idx_test_reads_content_item_id ON public.test_reads (content_item_id);
CREATE INDEX IF NOT EXISTS idx_learning_records_post_a ON public.learning_records (post_id_a);
CREATE INDEX IF NOT EXISTS idx_learning_records_post_b ON public.learning_records (post_id_b);
CREATE INDEX IF NOT EXISTS idx_social_posts_brand_sched_status
  ON public.social_posts (brand_id, scheduled_at, status);

