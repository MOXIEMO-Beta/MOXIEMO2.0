-- =============================================================================
-- MOXIEMO 2.0 — brand_id on ALL remaining tables
--
-- Tables covered here:
--   campaign_execution_items, campaign_recommendations, content_calendar_overrides
--   email_send_log, generation_history, tracked_links, goal_definitions
--   audits, feedback, social_media_assets
--
-- Pattern (consistent with prior brand_id migrations):
--   1. ADD COLUMN IF NOT EXISTS  → nullable uuid FK to brands
--   2. Backfill via primary_brand_for(user_id)
--   3. CREATE INDEX IF NOT EXISTS
-- =============================================================================

-- ─── 1. campaign_execution_items ─────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'campaign_execution_items' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.campaign_execution_items
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.campaign_execution_items
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_campaign_exec_items_brand_date
  ON public.campaign_execution_items (brand_id, date ASC);

-- ─── 2. campaign_recommendations ─────────────────────────────────────────────
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'campaign_recommendations'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'campaign_recommendations' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.campaign_recommendations
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'campaign_recommendations'
  ) THEN
    UPDATE public.campaign_recommendations
      SET brand_id = public.primary_brand_for(user_id)
      WHERE brand_id IS NULL AND user_id IS NOT NULL;
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_campaign_recs_brand ON public.campaign_recommendations (brand_id)';
  END IF;
END $$;

-- ─── 3. content_calendar_overrides ───────────────────────────────────────────
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'content_calendar_overrides'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'content_calendar_overrides' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.content_calendar_overrides
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'content_calendar_overrides'
  ) THEN
    UPDATE public.content_calendar_overrides
      SET brand_id = public.primary_brand_for(user_id)
      WHERE brand_id IS NULL AND user_id IS NOT NULL;
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_content_cal_overrides_brand ON public.content_calendar_overrides (brand_id)';
  END IF;
END $$;

-- ─── 4. email_send_log ────────────────────────────────────────────────────────
-- email_send_log is a system/infra table (no user_id — keyed by recipient_email).
-- We add brand_id as a nullable column for future use when sending brand emails.
-- No backfill possible — no user_id exists on this table.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'email_send_log' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.email_send_log
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_email_send_log_brand_created
  ON public.email_send_log (brand_id, created_at DESC) WHERE brand_id IS NOT NULL;

-- ─── 5. generation_history ───────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'generation_history' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.generation_history
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.generation_history
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_generation_history_brand_time
  ON public.generation_history (brand_id, generated_at DESC);

-- ─── 6. tracked_links ────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tracked_links' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.tracked_links
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.tracked_links
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tracked_links_brand
  ON public.tracked_links (brand_id);

-- ─── 7. goal_definitions ─────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'goal_definitions' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.goal_definitions
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.goal_definitions
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_goal_definitions_brand
  ON public.goal_definitions (brand_id);

-- ─── 8. audits ────────────────────────────────────────────────────────────────
-- audits.user_id may be null (pre-login audits from the marketing site).
-- Only backfill where user_id is set.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'audits' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.audits
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'audits' AND column_name = 'user_id'
  ) THEN
    UPDATE public.audits
      SET brand_id = public.primary_brand_for(user_id)
      WHERE brand_id IS NULL AND user_id IS NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_audits_brand_created
  ON public.audits (brand_id, created_at DESC) WHERE brand_id IS NOT NULL;

-- ─── 9. feedback ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'feedback' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.feedback
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.feedback
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_feedback_brand_created
  ON public.feedback (brand_id, created_at DESC) WHERE brand_id IS NOT NULL;

-- ─── 10. social_media_assets ─────────────────────────────────────────────────
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'social_media_assets'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'social_media_assets' AND column_name = 'brand_id'
  ) THEN
    ALTER TABLE public.social_media_assets
      ADD COLUMN brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'social_media_assets'
  ) THEN
    UPDATE public.social_media_assets
      SET brand_id = public.primary_brand_for(user_id)
      WHERE brand_id IS NULL AND user_id IS NOT NULL;
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_social_media_assets_brand ON public.social_media_assets (brand_id)';
  END IF;
END $$;

-- =============================================================================
-- ENFORCE NOT NULL on the highest-risk tables now that backfill is complete.
-- Only for tables where every row has a user_id (i.e. backfill is total).
-- discovery_sessions, strategies, social_posts already have full backfill.
-- =============================================================================

-- Make brand_id NOT NULL on discovery_sessions (backfill guaranteed above)
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'discovery_sessions'
      AND column_name = 'brand_id' AND is_nullable = 'YES'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.discovery_sessions WHERE brand_id IS NULL
  ) THEN
    ALTER TABLE public.discovery_sessions ALTER COLUMN brand_id SET NOT NULL;
  END IF;
END $$;

-- Make brand_id NOT NULL on strategies
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'strategies'
      AND column_name = 'brand_id' AND is_nullable = 'YES'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.strategies WHERE brand_id IS NULL
  ) THEN
    ALTER TABLE public.strategies ALTER COLUMN brand_id SET NOT NULL;
  END IF;
END $$;

-- Make brand_id NOT NULL on social_posts
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'social_posts'
      AND column_name = 'brand_id' AND is_nullable = 'YES'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.social_posts WHERE brand_id IS NULL
  ) THEN
    ALTER TABLE public.social_posts ALTER COLUMN brand_id SET NOT NULL;
  END IF;
END $$;
