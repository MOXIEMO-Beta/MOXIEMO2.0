-- Allow one goal_definitions row per brand per user.
-- The original table had UNIQUE(user_id) which blocks multi-brand rows.
-- Drop it, then add a composite unique index on (user_id, brand_id) with
-- NULLS NOT DISTINCT so the no-brand path (brand_id IS NULL) also gets
-- exactly one row per user.

ALTER TABLE public.goal_definitions
  DROP CONSTRAINT IF EXISTS goal_definitions_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS goal_definitions_user_brand_uidx
  ON public.goal_definitions (user_id, brand_id)
  NULLS NOT DISTINCT;
