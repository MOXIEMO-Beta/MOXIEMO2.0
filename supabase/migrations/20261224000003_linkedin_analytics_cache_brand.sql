-- Add brand_id to linkedin_analytics_cache so each brand's LinkedIn analytics
-- are cached independently and do not bleed across brands.
alter table public.linkedin_analytics_cache
  add column if not exists brand_id uuid references public.brands(id) on delete cascade;

-- Index for fast brand-scoped cache lookups
create index if not exists idx_linkedin_analytics_cache_brand
  on public.linkedin_analytics_cache (user_id, brand_id, kind, window_days);
