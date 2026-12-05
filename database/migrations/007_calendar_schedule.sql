-- A Vercel schedule run can be delivered more than once. Commit a unique
-- receipt before importing, so duplicate delivery cannot advance the two-
-- successful-snapshot disappearance rule twice for the same scheduled run.
-- A crashed/failed occurrence stays claimed; the next regular occurrence tries
-- again under a different execution ID. Existing booking blocks remain intact.
create table public.calendar_sync_runs (
 execution_id text primary key check(length(execution_id) between 1 and 256),
 scheduled_at timestamptz not null,
 started_at timestamptz not null default now()
);
revoke all on public.calendar_sync_runs from public;
