-- =============================================================================
-- MOXIEMO 2.0 — Add where_you_stand to strategies + diagnosis section type
--
-- where_you_stand: the free MOXIE diagnosis paragraph written during the
-- staged pipeline (extract -> diagnose -> decide -> write). Always free.
-- Never RLS-restricted — anonymous reads are fine because the column only
-- holds the already-visible diagnostic paragraph, not paid strategy content.
--
-- strategy_sections 'diagnosis' row: section_key='diagnosis', is_paid=false,
-- sort_order=0. The reveal page reads this row to render the free section.
-- =============================================================================

-- 1. Add where_you_stand column to strategies (idempotent)
ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS where_you_stand text;

-- 2. Index for fast lookup alongside positioning_statement on the reveal page
CREATE INDEX IF NOT EXISTS idx_strategies_where_you_stand
  ON public.strategies (id)
  WHERE where_you_stand IS NOT NULL;
