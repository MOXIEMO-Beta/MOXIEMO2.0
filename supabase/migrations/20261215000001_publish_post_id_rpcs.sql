-- Atomic jsonb merge helpers for publish-social-post.
-- Eliminates the SELECT-then-UPDATE read-modify-write race on platform_post_ids.

CREATE OR REPLACE FUNCTION public.merge_platform_post_id(
  p_post_id   uuid,
  p_key       text,
  p_value     text,
  p_status    text,
  p_published_at timestamptz
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.social_posts
  SET
    status        = p_status,
    published_at  = p_published_at,
    platform_post_ids = COALESCE(platform_post_ids, '{}'::jsonb) || jsonb_build_object(p_key, p_value)
  WHERE id = p_post_id;
$$;

CREATE OR REPLACE FUNCTION public.merge_zernio_post_id(
  p_post_id       uuid,
  p_zernio_post_id text,
  p_accepted_at   timestamptz
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.social_posts
  SET
    status            = 'publishing',
    platform_post_ids = COALESCE(platform_post_ids, '{}'::jsonb)
                        || jsonb_build_object(
                             'zernio_post_id',    p_zernio_post_id,
                             'zernio_accepted_at', p_accepted_at
                           )
  WHERE id = p_post_id;
$$;
