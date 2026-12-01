-- =============================================================================
-- MOXIEMO 2.0 — brand_id on final remaining user-scoped tables
--
-- Tables: subscriber_segments, pillar_feed_cache, brand_image_cache,
--         pending_pages_connections, sms_consent
--
-- System/infra tables (no brand_id needed):
--   webhook_events     — keyed by provider event id, no user scope
--   feature_flags      — global admin-managed flags
--   cookie_consents    — keyed by visitor/session, pre-auth
--   suppressed_emails  — keyed by email address, no user_id
--   email_send_state   — internal email queue state
--   email_unsubscribe_tokens — keyed by token, no user_id
--   beta_codes         — admin-managed, no user scope
--   waitlist           — pre-auth reservations
--   reservations       — pre-auth
--   question_examples  — static admin content
--   questions          — static admin content
--   playbook_rules     — admin content
--   playbook_rule_versions — audit trail of admin edits
--   gate_coaching      — admin content
--   accounts           — is the brand owner, doesn't need brand_id on itself
--   brands             — is the brand itself
-- =============================================================================

-- ─── 1. subscriber_segments ───────────────────────────────────────────────────
ALTER TABLE public.subscriber_segments
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;

UPDATE public.subscriber_segments
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscriber_segments_brand
  ON public.subscriber_segments (brand_id);

-- ─── 2. pillar_feed_cache ─────────────────────────────────────────────────────
-- Cache table — brand_id allows future multi-brand cache keys
ALTER TABLE public.pillar_feed_cache
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;

UPDATE public.pillar_feed_cache
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pillar_feed_cache_brand
  ON public.pillar_feed_cache (brand_id) WHERE brand_id IS NOT NULL;

-- ─── 3. brand_image_cache ─────────────────────────────────────────────────────
ALTER TABLE public.brand_image_cache
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;

UPDATE public.brand_image_cache
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_brand_image_cache_brand
  ON public.brand_image_cache (brand_id) WHERE brand_id IS NOT NULL;

-- ─── 4. pending_pages_connections ────────────────────────────────────────────
-- Temporary OAuth handshake table — brand_id for multi-brand LinkedIn connections
ALTER TABLE public.pending_pages_connections
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;

UPDATE public.pending_pages_connections
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pending_pages_brand
  ON public.pending_pages_connections (brand_id) WHERE brand_id IS NOT NULL;

-- ─── 5. sms_consent ──────────────────────────────────────────────────────────
-- Legal consent record — brand_id for future multi-brand SMS campaigns
ALTER TABLE public.sms_consent
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;

UPDATE public.sms_consent
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sms_consent_brand
  ON public.sms_consent (brand_id) WHERE brand_id IS NOT NULL;
