-- Admin RLS policies for profiles, strategies, generation_jobs, admin_cost_summary
-- Without these, the admin dashboard only sees the admin's own rows.

-- profiles: admin can read all rows
DROP POLICY IF EXISTS "admin read profiles" ON public.profiles;
CREATE POLICY "admin read profiles" ON public.profiles
  FOR SELECT USING (public.is_app_admin());

-- profiles: admin can update any row (needed for plan changes from admin panel)
DROP POLICY IF EXISTS "admin update profiles" ON public.profiles;
CREATE POLICY "admin update profiles" ON public.profiles
  FOR UPDATE USING (public.is_app_admin());

-- strategies: admin can read all rows
DROP POLICY IF EXISTS "admin read strategies" ON public.strategies;
CREATE POLICY "admin read strategies" ON public.strategies
  FOR SELECT USING (public.is_app_admin());

-- generation_jobs: admin can read all rows (costs + health tabs)
DROP POLICY IF EXISTS "admin read generation_jobs" ON public.generation_jobs;
CREATE POLICY "admin read generation_jobs" ON public.generation_jobs
  FOR SELECT USING (public.is_app_admin());
