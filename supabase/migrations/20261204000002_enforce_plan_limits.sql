-- Enforce plan limits at the database layer.
-- clarity:  max 1 brand, max 3 social accounts
-- momentum: max 2 brands, max 6 social accounts

-- ── Brand limit ───────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.check_brand_limit()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_account_id uuid;
  v_plan       text;
  v_limit      int;
  v_count      int;
BEGIN
  v_account_id := NEW.account_id;

  SELECT COALESCE(plan, 'clarity') INTO v_plan
    FROM public.accounts WHERE id = v_account_id;

  v_limit := CASE v_plan
    WHEN 'momentum' THEN 2
    ELSE 1
  END;

  -- Admins bypass
  IF EXISTS (
    SELECT 1 FROM public.accounts a
    JOIN public.profiles p ON p.id = a.owner_id
    WHERE a.id = v_account_id AND p.is_admin = true
  ) THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO v_count
    FROM public.brands WHERE account_id = v_account_id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'brand_limit_reached: % plan allows % brand(s)', v_plan, v_limit;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_brand_limit ON public.brands;
CREATE TRIGGER trg_check_brand_limit
  BEFORE INSERT ON public.brands
  FOR EACH ROW EXECUTE FUNCTION public.check_brand_limit();

-- ── Social account limit ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.check_social_account_limit()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_user   uuid;
  v_plan   text;
  v_limit  int;
  v_count  int;
BEGIN
  v_user := NEW.user_id;

  SELECT COALESCE(a.plan, 'clarity') INTO v_plan
    FROM public.profiles p
    LEFT JOIN public.accounts a ON a.owner_id = p.id
    WHERE p.id = v_user;

  v_limit := CASE v_plan
    WHEN 'momentum' THEN 6
    ELSE 3
  END;

  -- Admins bypass
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user AND is_admin = true) THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO v_count
    FROM public.social_connections WHERE user_id = v_user;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'social_account_limit_reached: % plan allows % social account(s)', v_plan, v_limit;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_social_account_limit ON public.social_connections;
CREATE TRIGGER trg_check_social_account_limit
  BEFORE INSERT ON public.social_connections
  FOR EACH ROW EXECUTE FUNCTION public.check_social_account_limit();
