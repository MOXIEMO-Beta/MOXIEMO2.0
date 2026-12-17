-- Add approved_at column queried by QueueTab (causes SELECT error when missing)
ALTER TABLE public.social_posts
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

-- Make brand_id nullable so Content bridge insert doesn't fail when brand isn't loaded yet
ALTER TABLE public.social_posts
  ALTER COLUMN brand_id DROP NOT NULL;
