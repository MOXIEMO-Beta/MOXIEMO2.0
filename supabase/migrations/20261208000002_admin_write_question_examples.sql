-- Allow admin users to insert, update, and delete question examples
-- (read policy already exists as "authenticated_read_examples")

CREATE POLICY "admin_write_examples" ON public.question_examples
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin = true)
  );
