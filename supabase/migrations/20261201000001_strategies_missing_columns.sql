-- =============================================================================
-- MOXIEMO 2.0 — Add missing columns to strategies table
--
-- The frontend selects: target_audience, brand_voice, tone_guidelines,
-- avoid_phrases, strength_score, archetype, primary_goal
-- None of these exist in the original CREATE TABLE from the Lovable era.
-- This migration adds them all as nullable so existing rows are unaffected.
-- =============================================================================

-- target_audience: alias for ideal_client (some frontend paths use both)
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS target_audience text;

-- brand_voice: free-text brand voice description
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS brand_voice text;

-- tone_guidelines: platform-specific tone rules
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS tone_guidelines text;

-- avoid_phrases: words/phrases the brand never uses
-- Stored as jsonb array (consistent with how BrandHub writes it)
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS avoid_phrases jsonb DEFAULT '[]'::jsonb;

-- strength_score: 0-100 AI-scored strategy completeness
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS strength_score integer CHECK (strength_score BETWEEN 0 AND 100);

-- archetype: brand archetype (e.g. "The Expert", "The Guide")
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS archetype text;

-- primary_goal: the user's stated primary business goal
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS primary_goal text;

-- methodology: approach/framework text (referenced in synthesize-strategy output)
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS methodology text;

-- =============================================================================
-- Backfill: target_audience ← ideal_client (they are the same field,
-- ideal_client was the original name, target_audience the new one)
-- =============================================================================
UPDATE public.strategies
  SET target_audience = ideal_client
  WHERE target_audience IS NULL AND ideal_client IS NOT NULL;

-- =============================================================================
-- Backfill: brand_voice ← voice_attributes jsonb → first string element
-- Some rows have voice_attributes as ["adjective1","adjective2"] — join as text
-- =============================================================================
UPDATE public.strategies
  SET brand_voice = (
    SELECT string_agg(val, ', ')
    FROM jsonb_array_elements_text(voice_attributes) AS val
  )
  WHERE brand_voice IS NULL
    AND voice_attributes IS NOT NULL
    AND jsonb_array_length(voice_attributes) > 0;

-- =============================================================================
-- Index: strength_score for admin dashboard sorting
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_strategies_strength_score
  ON public.strategies (strength_score DESC NULLS LAST)
  WHERE strength_score IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_strategies_brand_updated
  ON public.strategies (brand_id, updated_at DESC)
  WHERE brand_id IS NOT NULL;
