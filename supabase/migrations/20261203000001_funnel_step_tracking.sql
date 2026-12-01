-- Funnel step tracking — single source of truth for where a user is in the
-- pre-payment flow. Written on every step transition. On return login the app
-- reads this column and resumes exactly where the user left off.
--
-- Values (in order):
--   onboarding     → still inside 6-step onboarding (default for new users)
--   discovery      → onboarding done, inside 15-Q discovery chat
--   strategy       → discovery done, viewing free strategy glimpse / paywall
--   paid           → Stripe subscription active, full access

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS funnel_step TEXT NOT NULL DEFAULT 'onboarding',
  ADD COLUMN IF NOT EXISTS funnel_updated_at TIMESTAMPTZ DEFAULT now();

-- Backfill existing users based on what we already know from DB state.
-- Order matters — most advanced state wins.

-- Everyone starts at onboarding.
UPDATE public.profiles SET funnel_step = 'onboarding' WHERE funnel_step = 'onboarding';

-- Users who completed onboarding are at discovery.
UPDATE public.profiles
  SET funnel_step = 'discovery'
 WHERE onboarding_completed = true;

-- Users who have a completed discovery session are at strategy.
UPDATE public.profiles p
  SET funnel_step = 'strategy'
 WHERE onboarding_completed = true
   AND EXISTS (
     SELECT 1 FROM public.discovery_sessions ds
      WHERE ds.user_id = p.id
        AND ds.status = 'completed'
   );

-- Users who have a strategy row and are still founding_member are at strategy (paywall).
-- (same as above — they've seen the glimpse)
UPDATE public.profiles p
  SET funnel_step = 'strategy'
 WHERE EXISTS (
     SELECT 1 FROM public.strategies s WHERE s.user_id = p.id
   )
   AND NOT EXISTS (
     SELECT 1 FROM public.accounts a
      WHERE a.owner_id = p.id
        AND a.plan != 'founding_member'
   );

-- Users who have paid are at paid.
UPDATE public.profiles p
  SET funnel_step = 'paid'
 WHERE EXISTS (
     SELECT 1 FROM public.accounts a
      WHERE a.owner_id = p.id
        AND a.plan != 'founding_member'
   );

-- RLS: users can read/update their own funnel_step.
-- No separate policy needed — profiles RLS already covers this.

COMMENT ON COLUMN public.profiles.funnel_step IS
  'Pre-payment funnel position: onboarding | discovery | strategy | paid';
