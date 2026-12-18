-- Automatically backfill brand_id on social_posts whenever it is NULL but
-- the owning user has a brand. Runs as a BEFORE trigger so the INSERT/UPDATE
-- always lands with the correct brand_id — no code path can ever miss it.

CREATE OR REPLACE FUNCTION public.social_posts_set_brand_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.brand_id IS NULL AND NEW.user_id IS NOT NULL THEN
    SELECT id INTO NEW.brand_id
    FROM public.brands
    WHERE owner_id = NEW.user_id
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_social_posts_set_brand_id ON public.social_posts;

CREATE TRIGGER trg_social_posts_set_brand_id
  BEFORE INSERT OR UPDATE ON public.social_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.social_posts_set_brand_id();
