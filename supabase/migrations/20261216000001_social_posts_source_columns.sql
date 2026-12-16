-- Add source tracking columns to social_posts so Content and Campaign Planner
-- can bridge posts into the Social queue with dedup constraints.
ALTER TABLE public.social_posts
  ADD COLUMN IF NOT EXISTS source text,                      -- 'content' | 'campaign' | null
  ADD COLUMN IF NOT EXISTS source_content_item_id uuid REFERENCES public.content_items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL;

-- Unique constraint: one social_post per content_item (Content→Social bridge)
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_posts_source_content_item
  ON public.social_posts (source_content_item_id)
  WHERE source_content_item_id IS NOT NULL;

-- Unique constraint: one social_post per campaign slot (Campaign→Social bridge)
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_posts_source_campaign_scheduled
  ON public.social_posts (source_campaign_id, scheduled_at)
  WHERE source_campaign_id IS NOT NULL AND scheduled_at IS NOT NULL;

-- Index for filtering by source
CREATE INDEX IF NOT EXISTS idx_social_posts_source ON public.social_posts (source)
  WHERE source IS NOT NULL;
