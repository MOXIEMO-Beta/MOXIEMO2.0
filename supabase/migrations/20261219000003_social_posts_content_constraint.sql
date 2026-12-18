-- Replace partial index with a named unique constraint so Supabase upsert works.
-- Supabase .upsert({ onConflict: "source_content_item_id" }) requires a real
-- constraint, not a partial index.
DROP INDEX IF EXISTS public.idx_social_posts_source_content_item;

ALTER TABLE public.social_posts
  DROP CONSTRAINT IF EXISTS social_posts_source_content_item_id_key;

ALTER TABLE public.social_posts
  ADD CONSTRAINT social_posts_source_content_item_id_key
  UNIQUE (source_content_item_id);
