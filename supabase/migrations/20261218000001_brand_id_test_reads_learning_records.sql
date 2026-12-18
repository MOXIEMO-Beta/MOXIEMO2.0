-- Add brand_id to test_reads and learning_records so reads are properly
-- scoped when the user owns a brand (social_posts are stored with brand_id).
ALTER TABLE public.test_reads
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;

ALTER TABLE public.learning_records
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL;

-- Backfill existing rows from their owning user's primary brand
UPDATE public.test_reads
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

UPDATE public.learning_records
  SET brand_id = public.primary_brand_for(user_id)
  WHERE brand_id IS NULL AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_test_reads_brand
  ON public.test_reads (brand_id, read_at DESC);

CREATE INDEX IF NOT EXISTS idx_learning_records_brand
  ON public.learning_records (brand_id, created_at DESC);
