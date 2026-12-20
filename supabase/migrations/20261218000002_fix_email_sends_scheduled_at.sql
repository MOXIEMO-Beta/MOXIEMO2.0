-- Rename email_sends.scheduled_for → scheduled_at to match frontend usage.
-- social_posts was renamed in production_hardening; email_sends was missed.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'email_sends' AND column_name = 'scheduled_for'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'email_sends' AND column_name = 'scheduled_at'
  ) THEN
    ALTER TABLE public.email_sends RENAME COLUMN scheduled_for TO scheduled_at;
  END IF;
END $$;

DROP INDEX IF EXISTS idx_email_sends_scheduled_for;
CREATE INDEX IF NOT EXISTS idx_email_sends_scheduled_at ON public.email_sends(scheduled_at);
