-- Private property utility accounts and monthly invoices. No supplier credentials are stored.
create table public.utility_accounts (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,
 provider text not null check(length(trim(provider)) between 1 and 160),
 name text not null check(length(trim(name)) between 1 and 100),
 category text not null check(category in ('electricity','gas','water_sewer','internet','trash','other')),
 invoice_day integer check(invoice_day between 1 and 31),
 payment_due_day integer check(payment_due_day between 1 and 31),
 schedule_start_month date check(schedule_start_month is null or extract(day from schedule_start_month)=1),
 active boolean not null default true,
 notes text not null default '' check(length(notes)<=4000),
 source_label text check(length(source_label)<=300),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check((active and invoice_day is not null)=(schedule_start_month is not null))
);
create unique index utility_accounts_identity on public.utility_accounts(workspace_id,property_id,lower(trim(provider)),lower(trim(name)));
create index utility_accounts_workspace on public.utility_accounts(workspace_id,property_id);

create table public.utility_invoices (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces on delete cascade,
 account_id uuid not null references public.utility_accounts on delete restrict,
 property_id uuid not null references public.properties on delete restrict,
 billing_month date not null check(extract(day from billing_month)=1),
 amount numeric(14,2) check(amount is null or amount between 0 and 1000000000),
 invoice_received_date date,
 due_date date,
 reviewed_at timestamptz,
 reviewed_by uuid references public.auth_users on delete restrict,
 payment_status text not null default 'unknown' check(payment_status in ('unknown','unpaid','paid')),
 paid_date date,
 notes text not null default '' check(length(notes)<=4000),
 source_label text check(length(source_label)<=300),
 source_sheet text check(length(source_sheet)<=120),
 source_cell text check(length(source_cell)<=200),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 unique(account_id,billing_month),
 check((reviewed_at is null)=(reviewed_by is null)),
 check(reviewed_at is null or amount is not null),
 check((payment_status='paid')=(paid_date is not null)),
 check(payment_status<>'paid' or amount is not null)
);
create index utility_invoices_workspace on public.utility_invoices(workspace_id,property_id,billing_month);

create function public.check_utility_record() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare account public.utility_accounts; owner_id uuid;
begin
 if not exists(select 1 from public.properties where id=new.property_id and workspace_id=new.workspace_id) then
  raise exception 'UTILITY: Select a property in this workspace';
 end if;
 if tg_op='UPDATE' then
  if new.workspace_id is distinct from old.workspace_id or new.property_id is distinct from old.property_id then
   raise exception 'UTILITY: Property and workspace cannot be reassigned';
  end if;
  new.created_at=old.created_at;
 end if;
 if tg_table_name='utility_accounts' then
  -- Starting recurrence never backfills unknown historical bills. The browser
  -- cannot choose or backdate this boundary, and archiving stops its reminders.
  if not new.active or new.invoice_day is null then
   new.schedule_start_month=null;
  elsif tg_op='INSERT' then
   new.schedule_start_month=date_trunc('month',clock_timestamp() at time zone 'America/New_York')::date;
  elsif not old.active or old.invoice_day is null then
   new.schedule_start_month=date_trunc('month',clock_timestamp() at time zone 'America/New_York')::date;
  else
   new.schedule_start_month=old.schedule_start_month;
  end if;
 end if;
 if tg_table_name='utility_invoices' then
  select * into account from public.utility_accounts where id=new.account_id and workspace_id=new.workspace_id and property_id=new.property_id;
  if not found then raise exception 'UTILITY: Select a utility account in this property and workspace'; end if;
  if tg_op='UPDATE' and (new.account_id is distinct from old.account_id or new.billing_month is distinct from old.billing_month) then
   raise exception 'UTILITY: Account and billing month cannot be reassigned';
  end if;
  if new.reviewed_by is not null then
   select w.owner_id into owner_id from public.workspaces w where w.id=new.workspace_id;
   if new.reviewed_by is distinct from owner_id then raise exception 'UTILITY: Only the workspace owner can review utility invoices'; end if;
  end if;
  if new.invoice_received_date>(clock_timestamp() at time zone 'America/New_York')::date then raise exception 'UTILITY: Invoice receipt cannot be in the future'; end if;
  if new.paid_date>(clock_timestamp() at time zone 'America/New_York')::date then raise exception 'UTILITY: Payment confirmation cannot be in the future'; end if;
 end if;
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger utility_account_scope before insert or update on public.utility_accounts for each row execute function public.check_utility_record();
create trigger utility_invoice_scope before insert or update on public.utility_invoices for each row execute function public.check_utility_record();
revoke all on public.utility_accounts,public.utility_invoices from public;
revoke execute on function public.check_utility_record() from public;
