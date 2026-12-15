-- Add unique constraint on social_analytics(user_id, post_id, platform)
-- Required for upsert in fetch-social-analytics edge function.
-- Uses NULLS NOT DISTINCT so NULL post_id (account-level rows) don't collide.
ALTER TABLE public.social_analytics
  ADD CONSTRAINT social_analytics_user_post_platform_unique
  UNIQUE NULLS NOT DISTINCT (user_id, post_id, platform);
