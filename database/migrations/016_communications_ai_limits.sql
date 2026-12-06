-- Persistent per-workspace metering bounds accidental generation bursts across Functions.
create table public.communication_ai_usage (
 workspace_id uuid not null references public.workspaces on delete cascade,
 hour_bucket timestamptz not null, requests integer not null check(requests between 1 and 30),
 primary key(workspace_id,hour_bucket)
);
create function public.claim_communication_generation(p_workspace uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare used integer;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace) then return false; end if;
 insert into public.communication_ai_usage(workspace_id,hour_bucket,requests)
 values(p_workspace,date_trunc('hour',clock_timestamp()),1)
 on conflict(workspace_id,hour_bucket) do update set requests=communication_ai_usage.requests+1
 where communication_ai_usage.requests<30 returning requests into used;
 delete from public.communication_ai_usage where workspace_id=p_workspace and hour_bucket<clock_timestamp()-interval '2 days';
 return used is not null;
end $$;
revoke all on public.communication_ai_usage from public;
revoke execute on function public.claim_communication_generation(uuid) from public;
