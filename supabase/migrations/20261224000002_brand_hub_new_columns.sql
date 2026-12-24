-- Brand Hub expansion: add editable columns for do_say_phrases and
-- social_proof_items. Both are text arrays so TagListCard can read and
-- write them directly without touching enhanced_foundation JSONB.

ALTER TABLE public.strategies
  ADD COLUMN IF NOT EXISTS do_say_phrases   text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS social_proof_items text[] DEFAULT '{}';
