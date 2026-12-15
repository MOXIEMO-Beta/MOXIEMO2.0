-- test_reads: tracks day-7 and day-14 reads for published posts.
-- A "test" is a pair of posts being compared (pillar A vs pillar B, hook style, etc.).
-- Each row is one read on one post at one day milestone.
CREATE TABLE IF NOT EXISTS public.test_reads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id         uuid REFERENCES public.social_posts(id) ON DELETE SET NULL,
  content_item_id uuid REFERENCES public.content_items(id) ON DELETE SET NULL,
  platform        text NOT NULL,
  read_day        integer NOT NULL CHECK (read_day IN (7, 14)),
  impressions     integer,
  engagement_rate numeric(6,3),
  likes           integer,
  comments        integer,
  shares          integer,
  read_at         timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.test_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user manage test_reads" ON public.test_reads
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- One read per post per day milestone
CREATE UNIQUE INDEX IF NOT EXISTS uq_test_reads_post_day
  ON public.test_reads (post_id, read_day)
  WHERE post_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_test_reads_user ON public.test_reads (user_id, read_at DESC);

-- learning_records: AI-synthesised plain-language insight from a test read.
-- One record per test pair (two posts) per read_day — written by run-test-read edge fn.
CREATE TABLE IF NOT EXISTS public.learning_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_day        integer NOT NULL CHECK (read_day IN (7, 14)),
  -- The two post IDs being compared (nullable if single-post read)
  post_id_a       uuid REFERENCES public.social_posts(id) ON DELETE SET NULL,
  post_id_b       uuid REFERENCES public.social_posts(id) ON DELETE SET NULL,
  content_item_id_a uuid REFERENCES public.content_items(id) ON DELETE SET NULL,
  content_item_id_b uuid REFERENCES public.content_items(id) ON DELETE SET NULL,
  -- What was being tested
  test_variable   text,            -- e.g. "pillar", "hook style", "posting time"
  version_a_label text,            -- short label for post A
  version_b_label text,            -- short label for post B
  -- AI-written synthesis
  summary         text NOT NULL,   -- plain-language answer: what won and why
  evidence_strength text NOT NULL DEFAULT 'early',  -- 'early' | 'moderate' | 'strong'
  what_changed    text,            -- what MOXIEMO will do differently next month
  -- Raw numbers snapshot at time of writing
  metrics_snapshot jsonb,
  -- Phase 4+: approved strategy change
  strategy_change_proposed boolean NOT NULL DEFAULT false,
  strategy_change_approved boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.learning_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user manage learning_records" ON public.learning_records
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_learning_records_user ON public.learning_records (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

CREATE TRIGGER trg_learning_records_updated
  BEFORE UPDATE ON public.learning_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
