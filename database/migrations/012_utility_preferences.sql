-- Recipient preferences and private workbook provenance. Email delivery is not enabled.
create table public.utility_preferences (
 workspace_id uuid primary key references public.workspaces on delete cascade,
 email_recipients text[] not null default '{}',
 import_report jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default clock_timestamp(),
 check(cardinality(email_recipients)<=20),
 check(jsonb_typeof(import_report)='object')
);
create function public.check_utility_preferences() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare recipient text;
begin
 if tg_op='UPDATE' and new.workspace_id is distinct from old.workspace_id then raise exception 'UTILITY: Workspace cannot be reassigned'; end if;
 foreach recipient in array new.email_recipients loop
  if recipient is null or length(recipient)>254 or recipient !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$' then raise exception 'UTILITY: Enter valid reminder email addresses'; end if;
 end loop;
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger utility_preferences_scope before insert or update on public.utility_preferences for each row execute function public.check_utility_preferences();
revoke all on public.utility_preferences from public;
revoke execute on function public.check_utility_preferences() from public;
