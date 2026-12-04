-- RPC to merge execution plan keys into enhanced_foundation without a separate SELECT.
-- Uses Postgres || operator to deep-merge JSONB in one query.
create or replace function merge_enhanced_foundation(strategy_id uuid, patch text)
returns void
language plpgsql
security definer
as $$
begin
  update strategies
  set
    enhanced_foundation = coalesce(enhanced_foundation, '{}'::jsonb) || patch::jsonb,
    updated_at = now()
  where id = strategy_id;
end;
$$;
