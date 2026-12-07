-- =============================================================================
-- PRD 3 — Question bank seed + discovery_answers table
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. SEED QUESTIONS (Part 1, 2, 3 — idempotent)
-- ---------------------------------------------------------------------------

INSERT INTO public.questions (stable_key, part, set_code, maps_to, signal, skip_condition, sort_order, is_active)
VALUES
  -- Part 1: Brand core (all lanes)
  ('q_transformation',      '1', 'C',  'transformation',    'core_transformation',   NULL,            1,  true),
  ('q_ideal_client',        '1', 'C',  'ideal_client',      'ideal_client_profile',  NULL,            2,  true),
  ('q_pain_point',          '1', 'C',  'pain_point',        'primary_pain',          NULL,            3,  true),
  ('q_differentiation',     '1', 'C',  'anti_positioning',  'differentiation',       NULL,            4,  true),
  ('q_post_feeling',        '1', 'C',  'brand_voice',       'emotional_outcome',     NULL,            5,  true),

  -- Part 1: Brand core continued (Q6–Q11, all lanes)
  ('q_proof',               '1', 'C',  'social_proof',      'existing_proof',        NULL,            6,  true),
  ('q_revenue_model',       '1', 'C',  'business_model',    'revenue_model',         NULL,            7,  true),
  ('q_competitors',         '1', 'C',  'competitive_set',   'named_competitors',     NULL,            8,  true),
  ('q_current_channels',    '1', 'C',  'primary_channel',   'current_acquisition',   NULL,            9,  true),
  ('q_geography',           '1', 'C',  'market_geography',  'geographic_scope',      NULL,            10, true),
  ('q_business_stage',      '1', 'C',  'business_stage',    'stage_signal',          NULL,            11, true),

  -- Part 2: Voice + channel (all lanes)
  ('q_voice_sample',        '2', 'C',  'voice_attributes',  'voice_sample',          NULL,            12, true),
  ('q_never_sound',         '2', 'C',  'avoid_phrases',     'voice_avoidance',       NULL,            13, true),
  ('q_topics',              '2', 'C',  'content_pillars',   'content_topics',        NULL,            14, true),
  ('q_channel',             '2', 'C',  'primary_channel',   'channel_preference',    NULL,            15, true),
  ('q_format',              '2', 'C',  'posting_frequency', 'content_format',        NULL,            16, true),

  -- Part 3: C1-C6 shared
  ('q_c1_success_metric',   '3', 'C3', 'success_definition','success_metric',        NULL,            17, true),
  ('q_c2_business_goal',    '3', 'C3', 'business_goal',     'business_goal',         NULL,            18, true),
  ('q_c3_time_capacity',    '3', 'C3', 'time_capacity',     'time_capacity',         NULL,            19, true),
  ('q_c4_revenue_range',    '3', 'C3', NULL,                'revenue_range',         'user_may_skip', 20, true),
  ('q_c5_biggest_challenge','3', 'C3', NULL,                'biggest_challenge',     'user_may_skip', 21, true),
  ('q_c6_guardrails',       '3', 'C6', 'c6_guardrails',     'c6_never_publish',      NULL,            22, true),

  -- Part 3: DX conditional
  ('q_dx_revenue_detail',   '3', 'DX', NULL,                'revenue_detail',        'if_revenue_given',         23, true),
  ('q_dx_competitor_detail','3', 'DX', NULL,                'competitor_detail',     'if_differentiation_vague', 24, true),

  -- Part 3: Sharpen
  ('q_sh_offer',            '3', 'SH', NULL,                'sharpen_offer',         NULL,            25, true),
  ('q_sh_buyer',            '3', 'SH', NULL,                'sharpen_buyer',         NULL,            26, true),
  ('q_sh_differentiation',  '3', 'SH', NULL,                'sharpen_differentiation',NULL,           27, true),
  ('q_sh_goal',             '3', 'SH', NULL,                'sharpen_goal',          NULL,            28, true)

ON CONFLICT (stable_key) DO NOTHING;


-- ---------------------------------------------------------------------------
-- 2. SEED QUESTION EXAMPLES
-- ---------------------------------------------------------------------------

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'E',
  'I help fractional CFOs charge $600+ per hour by building the positioning that separates them from hired help.'
FROM public.questions q WHERE q.stable_key = 'q_transformation'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'G',
  'We help med spas generate 40 more bookings a month without increasing ad spend.'
FROM public.questions q WHERE q.stable_key = 'q_transformation'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'R',
  'We turn first-time guests into regulars -- most come back within 3 weeks.'
FROM public.questions q WHERE q.stable_key = 'q_transformation'
ON CONFLICT DO NOTHING;

-- q_ideal_client examples
INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'E',
  'Fractional executives earning $200K-$500K who are stuck competing on price.'
FROM public.questions q WHERE q.stable_key = 'q_ideal_client'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'G',
  'Med spa owners with 2-5 locations who rely on word of mouth and want to systematise referrals.'
FROM public.questions q WHERE q.stable_key = 'q_ideal_client'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'R',
  'Locals aged 28-45 who eat out 3+ times a week and care about the experience as much as the food.'
FROM public.questions q WHERE q.stable_key = 'q_ideal_client'
ON CONFLICT DO NOTHING;

-- q_pain_point examples
INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'E',
  'They are great at the work but invisible online -- no one knows they exist until a referral finds them.'
FROM public.questions q WHERE q.stable_key = 'q_pain_point'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'G',
  'Leads come in inconsistently -- good months and bad months -- with no reliable channel.'
FROM public.questions q WHERE q.stable_key = 'q_pain_point'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'R',
  'New guests do not come back. No system to bring them in again.'
FROM public.questions q WHERE q.stable_key = 'q_pain_point'
ON CONFLICT DO NOTHING;

-- q_c6_guardrails examples
INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'E',
  'Never quote client results without written permission. Never claim ROI numbers I cannot verify.'
FROM public.questions q WHERE q.stable_key = 'q_c6_guardrails'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'G',
  'Never post anything about pricing without approval. Never tag clients without asking.'
FROM public.questions q WHERE q.stable_key = 'q_c6_guardrails'
ON CONFLICT DO NOTHING;

INSERT INTO public.question_examples (question_id, business_type, example_text)
SELECT q.id, 'R',
  'Never post photos of staff without consent. Never make health claims about ingredients.'
FROM public.questions q WHERE q.stable_key = 'q_c6_guardrails'
ON CONFLICT DO NOTHING;


-- ---------------------------------------------------------------------------
-- 3. CREATE discovery_answers TABLE
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.discovery_answers (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id          uuid        NOT NULL REFERENCES public.discovery_sessions(id) ON DELETE CASCADE,
  user_id             uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brand_id            uuid        REFERENCES public.brands(id) ON DELETE SET NULL,
  question_stable_key text        NOT NULL,
  answer_text         text        NOT NULL,
  answer_version      int         NOT NULL DEFAULT 1,
  source              text        NOT NULL DEFAULT 'member' CHECK (source IN ('member','prefill','inferred','admin')),
  confirmation_status text        NOT NULL DEFAULT 'confirmed' CHECK (confirmation_status IN ('confirmed','unverified','inferred','unknown')),
  evidence_links      jsonb       DEFAULT '[]',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discovery_answers_session_question UNIQUE (session_id, question_stable_key)
);

ALTER TABLE public.discovery_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_answers FORCE ROW LEVEL SECURITY;

CREATE POLICY "user_own_answers" ON public.discovery_answers
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "service_all_answers" ON public.discovery_answers
  FOR ALL USING (auth.role() = 'service_role');

CREATE INDEX IF NOT EXISTS idx_discovery_answers_session ON public.discovery_answers (session_id);
CREATE INDEX IF NOT EXISTS idx_discovery_answers_user    ON public.discovery_answers (user_id);

CREATE TRIGGER trg_discovery_answers_updated
  BEFORE UPDATE ON public.discovery_answers
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ANALYZE public.discovery_answers;
