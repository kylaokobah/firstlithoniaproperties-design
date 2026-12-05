-- Apply after 001_cohost.sql. This expands operations without mixing rental calendars.
alter table public.properties add column rental_type text not null default 'furnished' check(rental_type in ('furnished','unfurnished','other'));
alter table public.properties add column county text not null default '';
alter table public.properties add column state text not null default '';
alter table public.properties add column notes text not null default '';
-- Zero means a count has not been recorded; no bedroom count is invented for a new asset.
alter table public.properties drop constraint properties_bedrooms_check;
alter table public.properties add constraint properties_bedrooms_check check(bedrooms between 0 and 30);

create table public.property_services (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,
 title text not null check(length(trim(title)) between 1 and 200),
 category text not null check(category in ('maintenance','repair','inspection','cleaning','other')),
 priority text not null default 'normal' check(priority in ('low','normal','urgent')),
 status text not null default 'open' check(status in ('open','scheduled','in_progress','completed','cancelled')),
 requested_date date not null, due_date date, completed_date date,
 vendor_contact_id uuid references public.contacts on delete set null, assignee text not null default '',
 cost numeric(14,2) check(cost is null or cost>=0), notes text not null default '',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(status<>'completed' or completed_date is not null),
 check(status='completed' or completed_date is null),
 check(completed_date is null or completed_date>=requested_date)
);
create index property_services_workspace on public.property_services(workspace_id,property_id,due_date);

create table public.property_obligations (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,
 title text not null check(length(trim(title)) between 1 and 200),
 kind text not null check(kind in ('property_tax','county_license','state_license','insurance','inspection','other')),
 jurisdiction text not null default '', reference_number text not null default '',
 due_date date not null, amount numeric(14,2) check(amount is null or amount>=0),
 recurrence text not null default 'none' check(recurrence in ('none','monthly','quarterly','annual')),
 status text not null default 'open' check(status in ('open','completed','not_applicable')),
 completed_date date, notes text not null default '', document_url text not null default '',
 previous_id uuid unique references public.property_obligations on delete restrict,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(status<>'completed' or completed_date is not null),
 check(status='completed' or completed_date is null),
 check(document_url='' or document_url ~ '^https://')
);
create index property_obligations_workspace on public.property_obligations(workspace_id,property_id,due_date);

alter table public.property_services enable row level security;
alter table public.property_obligations enable row level security;
create policy owner_read on public.property_services for select to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()));
create policy owner_read on public.property_obligations for select to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()));
revoke all on public.property_services,public.property_obligations from anon,authenticated;
grant select on public.property_services,public.property_obligations to authenticated;
grant all on public.property_services,public.property_obligations to service_role;

-- Scope foreign records in the database too, not only in the HTTP handler.
create or replace function public.check_portfolio_record() returns trigger language plpgsql set search_path=public as $$
begin
 if not exists(select 1 from public.properties where id=new.property_id and workspace_id=new.workspace_id) then raise exception 'PORTFOLIO: Select a property in this workspace'; end if;
 if tg_table_name='property_services' then
  if new.vendor_contact_id is not null and not exists(select 1 from public.contacts where id=new.vendor_contact_id and workspace_id=new.workspace_id) then raise exception 'PORTFOLIO: Select a contact in this workspace'; end if;
 else
  if new.previous_id is not null and not exists(select 1 from public.property_obligations where id=new.previous_id and workspace_id=new.workspace_id and property_id=new.property_id and status='completed') then raise exception 'PORTFOLIO: Renewal history must reference a completed obligation in this property'; end if;
 end if;
 if tg_op='UPDATE' and (new.workspace_id<>old.workspace_id or new.property_id<>old.property_id) then raise exception 'PORTFOLIO: Property and workspace cannot be reassigned'; end if;
 if tg_table_name='property_obligations' and tg_op='UPDATE' then
  if (new.status is distinct from old.status or new.completed_date is distinct from old.completed_date)
     and exists(select 1 from public.property_obligations where previous_id=old.id) then
   raise exception 'PORTFOLIO_CONFLICT: This obligation has a next renewal. Preserve its completion history and edit the next renewal separately';
  end if;
 end if;
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger portfolio_service_scope before insert or update on public.property_services for each row execute function public.check_portfolio_record();
create trigger portfolio_obligation_scope before insert or update on public.property_obligations for each row execute function public.check_portfolio_record();

-- Match the booking transaction's property lock before changing classification.
create or replace function public.check_property_classification() returns trigger language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.id::text,0));
 if tg_op='UPDATE' and new.rental_type<>old.rental_type and new.rental_type<>'furnished' then
  if exists(select 1 from public.reservations where property_id=new.id and status='confirmed' and check_out>(clock_timestamp() at time zone 'America/New_York')::date)
     or exists(select 1 from public.feeds where property_id=new.id and enabled) then
   raise exception 'PORTFOLIO_CONFLICT: Resolve future reservations and enabled calendar connections before changing this property type';
  end if;
 end if;
 if new.rental_type<>'furnished' then new.shared=false; end if;
 return new;
end $$;
create trigger portfolio_property_classification before insert or update on public.properties for each row execute function public.check_property_classification();

-- RPCs and direct service-role writes cannot create rental inventory on another asset.
create or replace function public.check_furnished_inventory() returns trigger language plpgsql set search_path=public as $$
declare prop public.properties;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.property_id::text,0));
 select * into prop from public.properties where id=new.property_id;
 if not found or prop.workspace_id<>new.workspace_id then raise exception 'PORTFOLIO: Select a property in this workspace'; end if;
 if tg_table_name='feeds' then
  if (tg_op='INSERT' or new.enabled) and prop.rental_type<>'furnished' then raise exception 'PORTFOLIO: Calendar connections require a furnished property'; end if;
 else
  if new.status='confirmed' and prop.rental_type<>'furnished' then raise exception 'PORTFOLIO: Reservations require a furnished property'; end if;
 end if;
 return new;
end $$;
create trigger furnished_reservation_inventory before insert or update of property_id,unit_id,check_in,check_out,status on public.reservations for each row execute function public.check_furnished_inventory();
create trigger furnished_calendar_inventory before insert or update of property_id,unit_id,enabled on public.feeds for each row execute function public.check_furnished_inventory();

create or replace function public.save_portfolio_property(p_workspace uuid,p_id uuid,p_values jsonb) returns public.properties language plpgsql security definer set search_path=public as $$
declare result public.properties;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace) then raise exception 'PORTFOLIO: Workspace not found'; end if;
 if p_id is null then
  insert into public.properties(workspace_id,name,location,bedrooms,bathrooms,rental_type,county,state,notes,color)
  values(p_workspace,p_values->>'name',coalesce(p_values->>'location',''),coalesce((p_values->>'bedrooms')::integer,0),coalesce((p_values->>'bathrooms')::numeric,0),coalesce(p_values->>'rental_type','unfurnished'),coalesce(p_values->>'county',''),coalesce(p_values->>'state',''),coalesce(p_values->>'notes',''),coalesce(p_values->>'color','#71839a')) returning * into result;
 else
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into result from public.properties where id=p_id and workspace_id=p_workspace for update;
  if not found then raise exception 'PORTFOLIO: Property not found'; end if;
  update public.properties set
   name=coalesce(p_values->>'name',name), location=coalesce(p_values->>'location',location),
   bedrooms=coalesce((p_values->>'bedrooms')::integer,bedrooms), bathrooms=coalesce((p_values->>'bathrooms')::numeric,bathrooms),
   rental_type=coalesce(p_values->>'rental_type',rental_type), county=coalesce(p_values->>'county',county),
   state=coalesce(p_values->>'state',state), notes=coalesce(p_values->>'notes',notes),color=coalesce(p_values->>'color',color)
  where id=p_id returning * into result;
 end if;
 return result;
end $$;
revoke all on function public.save_portfolio_property(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.save_portfolio_property(uuid,uuid,jsonb) to service_role;

-- Completion plus an explicitly confirmed next due date is one idempotent transaction.
create or replace function public.complete_property_obligation(p_workspace uuid,p_id uuid,p_completed date,p_create_next boolean,p_next_due date default null) returns jsonb language plpgsql security definer set search_path=public as $$
declare current_record public.property_obligations; next_record public.property_obligations;
begin
 select * into current_record from public.property_obligations where id=p_id and workspace_id=p_workspace for update;
 if not found then raise exception 'PORTFOLIO: Obligation not found'; end if;
 if p_completed is null then raise exception 'PORTFOLIO: Enter the completion date'; end if;
 if p_create_next is null then raise exception 'PORTFOLIO: Choose whether to create the next renewal'; end if;
 if current_record.status='not_applicable' then raise exception 'PORTFOLIO: Reopen this obligation before completing it'; end if;
 if current_record.status='completed' and current_record.completed_date<>p_completed then raise exception 'PORTFOLIO_CONFLICT: This obligation was already completed with a different date'; end if;
 if p_create_next and (current_record.recurrence='none' or p_next_due is null or p_next_due<=current_record.due_date) then raise exception 'PORTFOLIO: Confirm a next due date after the current due date for a recurring obligation'; end if;
 if not p_create_next and p_next_due is not null then raise exception 'PORTFOLIO: Select create next renewal to use a next due date'; end if;
 if p_create_next then
  select * into next_record from public.property_obligations where previous_id=p_id;
  if found and next_record.due_date<>p_next_due then raise exception 'PORTFOLIO_CONFLICT: A next renewal already exists with a different due date'; end if;
 end if;
 update public.property_obligations set status='completed',completed_date=p_completed where id=p_id returning * into current_record;
 if p_create_next and next_record.id is null then
  -- Close the current period before linking its successor. Both writes roll back
  -- together if successor creation fails; history guards then keep it closed.
  insert into public.property_obligations(workspace_id,property_id,title,kind,jurisdiction,reference_number,due_date,amount,recurrence,notes,document_url,previous_id)
  values(current_record.workspace_id,current_record.property_id,current_record.title,current_record.kind,current_record.jurisdiction,current_record.reference_number,p_next_due,null,current_record.recurrence,'Confirm the due date and amount against the next official notice.','',current_record.id) returning * into next_record;
 end if;
 return jsonb_build_object('obligation',to_jsonb(current_record),'next_obligation',case when next_record.id is null then null else to_jsonb(next_record) end);
end $$;
revoke all on function public.complete_property_obligation(uuid,uuid,date,boolean,date) from public,anon,authenticated;
grant execute on function public.complete_property_obligation(uuid,uuid,date,boolean,date) to service_role;
