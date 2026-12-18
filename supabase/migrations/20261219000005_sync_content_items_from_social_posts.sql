-- Backfill: sync content_items.status/published_at from social_posts
-- for any rows that are out of sync.
UPDATE public.content_items ci
SET
  status     = sp.status,
  published_at = sp.published_at
FROM public.social_posts sp
WHERE sp.source_content_item_id = ci.id
  AND sp.status IN ('published', 'publishing', 'failed')
  AND ci.status != sp.status;

-- Trigger: whenever social_posts status changes to published/publishing/failed,
-- keep the linked content_items row in sync automatically.
CREATE OR REPLACE FUNCTION public.sync_content_item_from_social_post()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.source_content_item_id IS NOT NULL
     AND NEW.status IN ('published', 'publishing', 'failed')
     AND (OLD IS NULL OR OLD.status IS DISTINCT FROM NEW.status)
  THEN
    UPDATE public.content_items
    SET
      status      = NEW.status,
      published_at = CASE WHEN NEW.status = 'published' THEN NEW.published_at ELSE published_at END
    WHERE id = NEW.source_content_item_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_content_item_from_social_post ON public.social_posts;

CREATE TRIGGER trg_sync_content_item_from_social_post
  AFTER INSERT OR UPDATE OF status ON public.social_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_content_item_from_social_post();
