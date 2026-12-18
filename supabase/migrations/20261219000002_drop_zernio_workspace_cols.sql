-- Roll back workspace columns — using Zernio profiles (not workspaces) for multi-tenancy.
ALTER TABLE public.accounts
  DROP COLUMN IF EXISTS zernio_workspace_id,
  DROP COLUMN IF EXISTS zernio_api_key;
