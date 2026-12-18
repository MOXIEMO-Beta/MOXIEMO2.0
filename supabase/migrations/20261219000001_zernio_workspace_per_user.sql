-- Each MOXIEMO account gets its own Zernio workspace.
-- The workspace API key is used for all Zernio calls for that user.
-- The master ZERNIO_API_KEY is only used to provision new workspaces.
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS zernio_workspace_id text,
  ADD COLUMN IF NOT EXISTS zernio_api_key      text;
