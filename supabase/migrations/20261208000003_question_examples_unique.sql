-- Add unique constraint on question_examples so each question has at most
-- one example per business type. Required for ON CONFLICT upserts and to
-- prevent duplicate rows from breaking maybeSingle() queries.

ALTER TABLE public.question_examples
  ADD CONSTRAINT question_examples_question_biz_unique
  UNIQUE (question_id, business_type);
