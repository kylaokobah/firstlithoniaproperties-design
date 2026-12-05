-- Apply after 001_cohost.sql and 002_portfolio.sql.
-- Dates and HH:mm times describe local Atlanta schedules, not UTC instants.
create table public.laundry_loads (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict, unit_id uuid references public.units on delete restrict,
 provider text not null default 'HappyNest' check(length(trim(provider)) between 1 and 100),
 bag_label text not null check(length(trim(bag_label)) between 1 and 150),
 bag_count integer check(bag_count is null or bag_count between 1 and 1000), contents text not null default '',
 status text not null default 'at_property' check(status in ('at_property','ready_for_pickup','picked_up','at_laundry','out_for_delivery','returned','cancelled')),
 current_location text not null check(length(trim(current_location)) between 1 and 300),
 pickup_date date, pickup_time text not null default '', return_date date, return_time text not null default '',
 actual_pickup_date date, actual_return_date date,
 booking_reference text not null default '', cost numeric(14,2) check(cost is null or cost between 0 and 1000000000), notes text not null default '',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(pickup_time='' or pickup_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 check(return_time='' or return_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 check(pickup_date is not null or pickup_time=''), check(return_date is not null or return_time=''),
 check(return_date is null or pickup_date is null or return_date>=pickup_date),
 check(return_date is distinct from pickup_date or pickup_time='' or return_time='' or return_time>=pickup_time),
 check(actual_return_date is null or (actual_pickup_date is not null and actual_return_date>=actual_pickup_date)),
 check(status not in ('at_property','ready_for_pickup') or (actual_pickup_date is null and actual_return_date is null)),
 check(status not in ('picked_up','at_laundry','out_for_delivery','returned') or actual_pickup_date is not null),
 check(status not in ('picked_up','at_laundry','out_for_delivery') or actual_return_date is null),
 check(status<>'returned' or actual_return_date is not null)
);
create index laundry_loads_workspace on public.laundry_loads(workspace_id,property_id,pickup_date);

create table public.cleaning_visits (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict, unit_id uuid references public.units on delete restrict,
 cleaner_contact_id uuid references public.contacts on delete set null, cleaner_name text not null default '',
 service_date date not null, start_time text not null, end_time text not null default '',
 status text not null default 'scheduled' check(status in ('scheduled','confirmed','in_progress','completed','cancelled')),
 cleaning_type text not null default 'turnover' check(cleaning_type in ('turnover','deep_clean','routine','inspection')),
 related_reservation_id uuid references public.reservations on delete restrict, completed_date date,
 cost numeric(14,2) check(cost is null or cost between 0 and 1000000000), notes text not null default '',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(cleaner_contact_id is not null or length(trim(cleaner_name)) between 1 and 150),
 check(start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 check(end_time='' or (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and end_time>start_time)),
 check(status<>'completed' or completed_date is not null),
 check(status='completed' or completed_date is null),
 check(completed_date is null or completed_date>=service_date)
);
create index cleaning_visits_workspace on public.cleaning_visits(workspace_id,property_id,service_date,start_time);

alter table public.laundry_loads enable row level security;
alter table public.cleaning_visits enable row level security;
create policy owner_read on public.laundry_loads for select to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()));
create policy owner_read on public.cleaning_visits for select to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()));
revoke all on public.laundry_loads,public.cleaning_visits from anon,authenticated;
grant select on public.laundry_loads,public.cleaning_visits to authenticated;
grant all on public.laundry_loads,public.cleaning_visits to service_role;

-- Foreign references are checked in the database as well as in HTTP routes.
create or replace function public.check_operation_record() returns trigger language plpgsql set search_path=public as $$
declare prop public.properties; linked public.reservations;
begin
 select * into prop from public.properties where id=new.property_id and workspace_id=new.workspace_id;
 if not found then raise exception 'OPERATIONS: Select a property in this workspace'; end if;
 if tg_op='UPDATE' and (new.workspace_id is distinct from old.workspace_id or new.property_id is distinct from old.property_id or new.unit_id is distinct from old.unit_id) then
  raise exception 'OPERATIONS: Property and room cannot be reassigned on an existing record';
 end if;
 -- Classification can disable new room schedules, but immutable records still
 -- need completion/history updates for the same physical room afterward.
 if new.unit_id is not null and ((tg_op='INSERT' and not prop.shared) or not exists(select 1 from public.units where id=new.unit_id and property_id=new.property_id)) then
  raise exception 'OPERATIONS: Select a room belonging to this shared property';
 end if;
 if tg_table_name='cleaning_visits' then
  if new.cleaner_contact_id is not null and not exists(select 1 from public.contacts where id=new.cleaner_contact_id and workspace_id=new.workspace_id) then
   raise exception 'OPERATIONS: Select a cleaner contact in this workspace';
  end if;
  if new.related_reservation_id is not null then
   select * into linked from public.reservations where id=new.related_reservation_id and workspace_id=new.workspace_id and property_id=new.property_id;
   if not found or (new.unit_id is not null and linked.unit_id is not null and new.unit_id<>linked.unit_id) then
    raise exception 'OPERATIONS: Select a reservation matching this property and room';
   end if;
  end if;
 end if;
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger laundry_load_scope before insert or update on public.laundry_loads for each row execute function public.check_operation_record();
create trigger cleaning_visit_scope before insert or update on public.cleaning_visits for each row execute function public.check_operation_record();
