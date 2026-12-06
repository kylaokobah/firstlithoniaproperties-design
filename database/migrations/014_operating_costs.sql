-- Broaden the existing expense ledger without copying or recounting historical utilities.
alter table public.utility_accounts drop constraint utility_accounts_category_check;
alter table public.utility_accounts add constraint utility_accounts_category_check check(category in ('electricity','gas','water_sewer','internet','trash','security','lawn','pest','mosquito','hoa','assessment','property_tax','insurance','license','inspection','repairs','fees','other'));
alter table public.utility_accounts add column billing_frequency text not null default 'monthly' check(billing_frequency in ('monthly','every_two_months','quarterly','annual','one_off'));
alter table public.utility_accounts add column invoice_month integer check(invoice_month between 1 and 12);
alter table public.utility_accounts add constraint operating_cost_schedule check(
 (billing_frequency not in ('monthly','one_off') or invoice_month is null)
 and (billing_frequency<>'one_off' or invoice_day is null)
 and (billing_frequency not in ('every_two_months','quarterly','annual') or invoice_day is null or invoice_month is not null)
);

create or replace function public.check_utility_record() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare account public.utility_accounts; owner_id uuid;
begin
 if not exists(select 1 from public.properties where id=new.property_id and workspace_id=new.workspace_id) then raise exception 'UTILITY: Select a property in this workspace'; end if;
 if tg_op='UPDATE' then
  if new.workspace_id is distinct from old.workspace_id or new.property_id is distinct from old.property_id then raise exception 'UTILITY: Property and workspace cannot be reassigned'; end if;
  new.created_at=old.created_at;
 end if;
 if tg_table_name='utility_accounts' then
  if not new.active or new.invoice_day is null or new.billing_frequency='one_off' then new.schedule_start_month=null;
  elsif tg_op='INSERT' then new.schedule_start_month=date_trunc('month',clock_timestamp() at time zone 'America/New_York')::date;
  elsif not old.active or old.invoice_day is null or new.billing_frequency is distinct from old.billing_frequency or new.invoice_month is distinct from old.invoice_month then
   new.schedule_start_month=date_trunc('month',clock_timestamp() at time zone 'America/New_York')::date;
  else new.schedule_start_month=old.schedule_start_month;
  end if;
 end if;
 if tg_table_name='utility_invoices' then
  select * into account from public.utility_accounts where id=new.account_id and workspace_id=new.workspace_id and property_id=new.property_id;
  if not found then raise exception 'UTILITY: Select a utility account in this property and workspace'; end if;
  if tg_op='UPDATE' and (new.account_id is distinct from old.account_id or new.billing_month is distinct from old.billing_month) then raise exception 'UTILITY: Account and billing month cannot be reassigned'; end if;
  if new.reviewed_by is not null then
   select w.owner_id into owner_id from public.workspaces w where w.id=new.workspace_id;
   if new.reviewed_by is distinct from owner_id then raise exception 'UTILITY: Only the workspace owner can review utility invoices'; end if;
  end if;
  if new.invoice_received_date>(clock_timestamp() at time zone 'America/New_York')::date then raise exception 'UTILITY: Invoice receipt cannot be in the future'; end if;
  if new.paid_date>(clock_timestamp() at time zone 'America/New_York')::date then raise exception 'UTILITY: Payment confirmation cannot be in the future'; end if;
 end if;
 new.updated_at=clock_timestamp();return new;
end $$;

-- Planning equivalents are deliberately separate from actual invoice costs.
create table public.annual_cost_plans (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,
 year integer not null check(year between 1900 and 2200),
 title text not null check(length(trim(title)) between 1 and 200),
 category text not null check(category in ('electricity','gas','water_sewer','internet','trash','security','lawn','pest','mosquito','hoa','assessment','property_tax','insurance','license','inspection','repairs','fees','other')),
 provider text not null default '' check(length(provider)<=160),
 amount_per_occurrence numeric(14,2) check(amount_per_occurrence is null or amount_per_occurrence between 0 and 1000000000),
 occurrences_per_year integer check(occurrences_per_year between 1 and 366),
 cost_basis text not null default 'unknown' check(cost_basis in ('rate','quote','included_elsewhere','unknown')),
 funding_method text not null default 'unknown' check(funding_method in ('direct','mortgage_escrow','included_elsewhere','unknown')),
 notes text not null default '' check(length(notes)<=4000),active boolean not null default true,
 source_label text check(length(source_label)<=300),source_sheet text check(length(source_sheet)<=120),source_cell text check(length(source_cell)<=200),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create index annual_cost_plans_workspace on public.annual_cost_plans(workspace_id,property_id,year);
create function public.check_annual_cost_plan() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
 if not exists(select 1 from public.properties where id=new.property_id and workspace_id=new.workspace_id) then raise exception 'OPERATING: Select a property in this workspace'; end if;
 if tg_op='UPDATE' then
  if new.workspace_id is distinct from old.workspace_id or new.property_id is distinct from old.property_id or new.year is distinct from old.year then raise exception 'OPERATING: Property, workspace and planning year cannot be reassigned'; end if;
  new.created_at=old.created_at;
 end if;
 new.updated_at=clock_timestamp();return new;
end $$;
create trigger annual_cost_plan_scope before insert or update on public.annual_cost_plans for each row execute function public.check_annual_cost_plan();

-- Imported unallocated source rows remain auditable even after being assigned.
create table public.unassigned_cost_entries (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 provider text not null check(length(trim(provider)) between 1 and 160),service_name text not null check(length(trim(service_name)) between 1 and 100),
 category text not null check(category in ('electricity','gas','water_sewer','internet','trash','security','lawn','pest','mosquito','hoa','assessment','property_tax','insurance','license','inspection','repairs','fees','other')),
 source_group text not null default '' check(length(source_group)<=160),
 bookkeeping_month date not null check(extract(day from bookkeeping_month)=1),
 amount numeric(14,2) not null check(amount between 0 and 1000000000),source_date date,
 source_basis text not null default '' check(length(source_basis)<=200),source_record_id text not null check(length(trim(source_record_id)) between 1 and 100),
 notes text not null default '' check(length(notes)<=4000),source_label text check(length(source_label)<=300),source_sheet text check(length(source_sheet)<=120),source_cell text check(length(source_cell)<=200),
 assigned_invoice_id uuid references public.utility_invoices on delete restrict,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 unique(workspace_id,source_record_id)
);
create index unassigned_cost_entries_workspace on public.unassigned_cost_entries(workspace_id,assigned_invoice_id,bookkeeping_month);
create function public.check_unassigned_cost_entry() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
 if tg_op='UPDATE' then
  if (to_jsonb(new)-'assigned_invoice_id'-'updated_at') is distinct from (to_jsonb(old)-'assigned_invoice_id'-'updated_at') then raise exception 'OPERATING: Imported source expense details cannot be changed'; end if;
  if old.assigned_invoice_id is not null and new.assigned_invoice_id is distinct from old.assigned_invoice_id then raise exception 'OPERATING: This source expense has already been assigned'; end if;
 end if;
 if new.assigned_invoice_id is not null and not exists(
  select 1 from public.utility_invoices i join public.utility_accounts a on a.id=i.account_id
  where i.id=new.assigned_invoice_id and i.workspace_id=new.workspace_id and a.workspace_id=new.workspace_id and a.category=new.category and i.billing_month=new.bookkeeping_month
 ) then raise exception 'OPERATING: Allocation must match the source workspace, category and month'; end if;
 new.updated_at=clock_timestamp();return new;
end $$;
create trigger unassigned_cost_entry_scope before insert or update on public.unassigned_cost_entries for each row execute function public.check_unassigned_cost_entry();

create function public.assign_operating_cost_entries(p_workspace uuid,p_account uuid,p_entries jsonb,p_invoice_versions jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare account public.utility_accounts; period record; saved public.utility_invoices; affected integer; total integer; output jsonb='[]'::jsonb;
begin
 if p_entries is null or jsonb_typeof(p_entries)<>'array' or jsonb_array_length(p_entries) not between 1 and 200 then raise exception 'OPERATING: Select between 1 and 200 source expenses'; end if;
 if p_invoice_versions is null or jsonb_typeof(p_invoice_versions)<>'array' or jsonb_array_length(p_invoice_versions) not between 1 and 200 then raise exception 'OPERATING: Refresh the monthly invoice totals before assigning'; end if;
 select * into account from public.utility_accounts where id=p_account and workspace_id=p_workspace for update;
 if not found or not account.active then raise exception 'OPERATING: Select an active cost provider in this workspace'; end if;
 if exists(select 1 from jsonb_array_elements(p_entries) item where jsonb_typeof(item)<>'object' or not(item ? 'id' and item ? 'expected_updated_at') or (select count(*) from jsonb_object_keys(item))<>2) then raise exception 'OPERATING: Send valid source expense identities and versions'; end if;
 if (select count(distinct requested.id) from jsonb_to_recordset(p_entries) as requested(id uuid,expected_updated_at timestamptz))<>jsonb_array_length(p_entries) then raise exception 'OPERATING: Select each source expense once'; end if;
 perform e.id from public.unassigned_cost_entries e join jsonb_to_recordset(p_entries) as requested(id uuid,expected_updated_at timestamptz) on requested.id=e.id where e.workspace_id=p_workspace order by e.id for update of e;
 select count(*) into total from public.unassigned_cost_entries e join jsonb_to_recordset(p_entries) as requested(id uuid,expected_updated_at timestamptz) on requested.id=e.id
  where e.workspace_id=p_workspace and e.assigned_invoice_id is null and e.category=account.category and e.updated_at=requested.expected_updated_at;
 if total<>jsonb_array_length(p_entries) then raise exception 'OPERATING_CONFLICT: A source expense changed, was assigned, or does not match this provider category. Refresh before assigning'; end if;
 if exists(select 1 from jsonb_array_elements(p_invoice_versions) item where jsonb_typeof(item)<>'object' or not(item ? 'billing_month' and item ? 'expected_updated_at') or (select count(*) from jsonb_object_keys(item))<>2) then raise exception 'OPERATING: Send valid monthly invoice versions'; end if;
 if (select count(distinct requested.billing_month) from jsonb_to_recordset(p_invoice_versions) as requested(billing_month date,expected_updated_at timestamptz))<>jsonb_array_length(p_invoice_versions)
  or exists(select 1 from jsonb_to_recordset(p_invoice_versions) as requested(billing_month date,expected_updated_at timestamptz) where requested.billing_month is null or extract(day from requested.billing_month)<>1)
  or (select count(distinct e.bookkeeping_month) from public.unassigned_cost_entries e join jsonb_to_recordset(p_entries) as requested(id uuid,expected_updated_at timestamptz) on requested.id=e.id where e.workspace_id=p_workspace)<>jsonb_array_length(p_invoice_versions)
  or exists(select 1 from jsonb_to_recordset(p_invoice_versions) as requested(billing_month date,expected_updated_at timestamptz) where not exists(select 1 from public.unassigned_cost_entries e join jsonb_to_recordset(p_entries) as selected(id uuid,expected_updated_at timestamptz) on selected.id=e.id where e.workspace_id=p_workspace and e.bookkeeping_month=requested.billing_month))
 then raise exception 'OPERATING: Monthly invoice versions must cover exactly the selected expense months'; end if;
 for period in
  select e.bookkeeping_month,versions.expected_updated_at,sum(e.amount) amount,count(*) count,array_agg(e.id) ids,string_agg(e.source_record_id,', ' order by e.source_record_id) refs
  from public.unassigned_cost_entries e join jsonb_to_recordset(p_entries) as requested(id uuid,expected_updated_at timestamptz) on requested.id=e.id
  join jsonb_to_recordset(p_invoice_versions) as versions(billing_month date,expected_updated_at timestamptz) on versions.billing_month=e.bookkeeping_month
  where e.workspace_id=p_workspace group by e.bookkeeping_month,versions.expected_updated_at order by e.bookkeeping_month
 loop
  insert into public.utility_invoices as existing(workspace_id,property_id,account_id,billing_month,amount,reviewed_at,reviewed_by,payment_status,paid_date,notes,source_label)
  select p_workspace,account.property_id,account.id,period.bookkeeping_month,period.amount,null,null,'unknown',null,
   'Allocated recorded expenses. Only allocated source amounts are included; verify all charges and payment before marking reviewed. Source records: '||left(period.refs,1200),'Allocated recorded expenses'
  where period.expected_updated_at is null or exists(select 1 from public.utility_invoices current_invoice where current_invoice.account_id=account.id and current_invoice.billing_month=period.bookkeeping_month and current_invoice.updated_at=period.expected_updated_at)
  on conflict(account_id,billing_month) do update set amount=coalesce(existing.amount,0)+excluded.amount,reviewed_at=null,reviewed_by=null,payment_status='unknown',paid_date=null,
   notes=existing.notes||left(E'\n'||excluded.notes,greatest(4000-length(existing.notes),0)),source_label=coalesce(existing.source_label,excluded.source_label)
  where period.expected_updated_at is not null and existing.updated_at=period.expected_updated_at
  returning * into saved;
  if not found then raise exception 'OPERATING_CONFLICT: A monthly invoice changed after the allocation preview. Refresh before assigning'; end if;
  update public.unassigned_cost_entries set assigned_invoice_id=saved.id where workspace_id=p_workspace and id=any(period.ids) and assigned_invoice_id is null;
  get diagnostics affected=row_count;
  if affected<>period.count then raise exception 'OPERATING_CONFLICT: Source allocation changed while saving'; end if;
  output=output||jsonb_build_array(to_jsonb(saved)-'workspace_id');
 end loop;
 return jsonb_build_object('assigned_count',total,'invoices',output);
end $$;
revoke all on public.annual_cost_plans,public.unassigned_cost_entries from public;
revoke execute on function public.check_annual_cost_plan(),public.check_unassigned_cost_entry(),public.assign_operating_cost_entries(uuid,uuid,jsonb,jsonb) from public;
