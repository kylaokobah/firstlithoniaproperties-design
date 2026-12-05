-- PostgreSQL application schema. Authentication tables are created by 001_auth.sql.
create extension if not exists pgcrypto;
create table public.workspaces (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null unique references public.auth_users(id) on delete cascade,
 name text not null default 'CoHost', source_seeded_at timestamptz, created_at timestamptz not null default now()
);
create table public.properties (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 name text not null, location text not null default '', bedrooms integer not null check (bedrooms between 1 and 30),
 bathrooms numeric not null default 1, shared boolean not null default false, color text not null default '#426b58'
);
create table public.units (
 id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties on delete cascade,
 name text not null, unique(property_id,name)
);
create table public.contacts (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid references public.properties on delete set null, name text not null, company text not null default '',
 category text not null, phone text not null default '', email text not null default '', availability text not null default '',
 rate text not null default '', notes text not null default '', created_at timestamptz not null default now()
);
create table public.feeds (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete cascade, unit_id uuid references public.units on delete cascade,
 channel text not null check(channel in ('airbnb','vrbo')), label text not null,
 url text not null, export_token text not null unique default encode(gen_random_bytes(32),'hex'),
 enabled boolean not null default true, sync_lease_token uuid, sync_lease_until timestamptz, last_success_at timestamptz, last_attempt_at timestamptz, error text,
 check(channel <> 'vrbo' or unit_id is null)
);
create unique index feeds_listing_unique on public.feeds(property_id,coalesce(unit_id,'00000000-0000-0000-0000-000000000000'::uuid),channel);
create table public.reservations (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete cascade, unit_id uuid references public.units on delete cascade,
 guest_name text not null, check_in date not null, check_out date not null, channel text not null check(channel in ('direct','owner','airbnb','vrbo')),
 status text not null default 'confirmed' check(status in ('confirmed','cancelled')), notes text not null default '',
 feed_id uuid references public.feeds on delete restrict, external_uid text, missed_count integer not null default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(check_out > check_in), check(check_out <= check_in + 1095), unique(feed_id,external_uid)
);
create index reservations_dates on public.reservations(property_id,check_in,check_out) where status='confirmed';
create index reservations_workspace on public.reservations(workspace_id);

-- Only the trusted server can execute this RPC. Every path locks the same physical property.
create or replace function public.create_reservation(
 p_workspace uuid,p_property uuid,p_unit uuid,p_guest text,p_start date,p_end date,p_channel text,p_notes text
) returns public.reservations language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare result public.reservations; prop public.properties;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_property::text,0));
 select * into prop from public.properties where id=p_property and workspace_id=p_workspace;
 if not found then raise exception 'Property not found'; end if;
 if p_end<=p_start or p_end>p_start+1095 then raise exception 'Invalid stay dates'; end if;
 if p_unit is not null and (not prop.shared or not exists(select 1 from public.units where id=p_unit and property_id=p_property)) then raise exception 'Select a valid room in a shared property'; end if;
 if p_channel not in ('direct','owner') then raise exception 'Channel reservations must come from a feed'; end if;
 if p_channel='direct' and exists(select 1 from public.feeds f where f.property_id=p_property and f.enabled=true and (f.error is not null or f.last_success_at is null or f.last_success_at<clock_timestamp()-interval '30 minutes')) then raise exception 'STALE_CALENDAR: Refresh the connected calendars before adding a direct booking'; end if;
 if exists(select 1 from public.reservations r where r.property_id=p_property and r.status='confirmed' and r.check_in<p_end and r.check_out>p_start and (p_unit is null or r.unit_id is null or r.unit_id=p_unit)) then raise exception 'CONFLICT: These dates are already blocked for this property or room'; end if;
 insert into public.reservations(workspace_id,property_id,unit_id,guest_name,check_in,check_out,channel,notes) values(p_workspace,p_property,p_unit,p_guest,p_start,p_end,p_channel,coalesce(p_notes,'')) returning * into result;
 return result;
end $$;

-- Acquire a short exclusive lease before downloading. Concurrent clicks/jobs cannot
-- treat two parallel responses as two independent successful disappearance snapshots.
create or replace function public.acquire_feed_sync(p_feed uuid,p_lease uuid,p_url text) returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if p_lease is null then raise exception 'Missing sync lease'; end if;
 update public.feeds set sync_lease_token=p_lease,sync_lease_until=clock_timestamp()+interval '90 seconds',last_attempt_at=clock_timestamp()
 where id=p_feed and url=p_url and enabled=true and (sync_lease_until is null or sync_lease_until<=clock_timestamp());
 return found;
end $$;

-- A complete parsed snapshot is committed in one transaction. Every mutation requires
-- the current unexpired lease, checked again immediately before completing the transaction.
create or replace function public.apply_feed_snapshot(p_feed uuid,p_events jsonb,p_lease uuid) returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare f public.feeds; e jsonb; count_events integer:=0;
begin
 select * into f from public.feeds where id=p_feed and enabled=true;
 if not found then raise exception 'Feed not found'; end if;
 perform pg_advisory_xact_lock(hashtextextended(f.property_id::text,0));
 select * into f from public.feeds where id=p_feed for update;
 if not f.enabled then raise exception 'Feed is disabled'; end if;
 if p_lease is null or f.sync_lease_token is distinct from p_lease or f.sync_lease_until is null or f.sync_lease_until<=clock_timestamp() then raise exception 'Sync lease expired or replaced'; end if;
 if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events)>3000 then raise exception 'Invalid calendar snapshot'; end if;
 for e in select * from jsonb_array_elements(p_events) loop
  if jsonb_typeof(e)<>'object' or jsonb_typeof(e->'uid')<>'string' or coalesce(length(e->>'uid'),0)=0 or length(e->>'uid')>1000 then raise exception 'Missing or oversized calendar UID'; end if;
  if jsonb_typeof(e->'start')<>'string' or jsonb_typeof(e->'end')<>'string' or coalesce(e->>'start','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(e->>'end','') !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(e->'cancelled') is distinct from 'boolean' then raise exception 'Invalid imported event fields'; end if;
  if (e->>'end')::date <= (e->>'start')::date then raise exception 'Invalid imported dates'; end if;
  insert into public.reservations(workspace_id,property_id,unit_id,guest_name,check_in,check_out,channel,status,feed_id,external_uid,missed_count)
  values(f.workspace_id,f.property_id,f.unit_id,'Channel reservation',(e->>'start')::date,(e->>'end')::date,f.channel,case when e->>'cancelled'='true' then 'cancelled' else 'confirmed' end,f.id,e->>'uid',0)
  on conflict(feed_id,external_uid) do update set check_in=excluded.check_in,check_out=excluded.check_out,status=excluded.status,missed_count=0,updated_at=now();
  count_events:=count_events+1;
 end loop;
 -- Two complete successful snapshots are required before a disappeared event is released.
 update public.reservations r set missed_count=missed_count+1,updated_at=now(),status=case when missed_count+1>=2 then 'cancelled' else status end
 where r.feed_id=f.id and r.status='confirmed' and not exists(select 1 from jsonb_array_elements(p_events) AS snapshot_event(value) where snapshot_event.value->>'uid'=r.external_uid);
 if f.sync_lease_until<=clock_timestamp() then raise exception 'Sync lease expired before commit'; end if;
 update public.feeds set last_success_at=clock_timestamp(),error=null,sync_lease_token=null,sync_lease_until=null where id=f.id;
 return count_events;
end $$;

create or replace function public.fail_feed_sync(p_feed uuid,p_lease uuid,p_error text) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 -- A stale/expired worker can never overwrite a later worker's result.
 update public.feeds set error=left(p_error,1000),sync_lease_token=null,sync_lease_until=null where id=p_feed and sync_lease_token=p_lease;
end $$;

-- This is called only after server verification of the configured owner email.
-- Keeping the supplied directory out of browser code and generic auth bootstrap prevents exposure.
create or replace function public.seed_owner_reference(p_workspace uuid,p_properties jsonb,p_contacts jsonb) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare src jsonb; seeded timestamptz;
begin
 select source_seeded_at into seeded from public.workspaces where id=p_workspace for update;
 if not found then raise exception 'Workspace not found'; end if;
 if seeded is not null then return; end if;
 for src in select * from jsonb_array_elements(p_properties) loop
  update public.properties set location=src->>'location',bedrooms=(src->>'bedrooms')::integer,bathrooms=(src->>'bathrooms')::numeric,shared=(src->>'shared')::boolean,color=src->>'color'
  where workspace_id=p_workspace and name=src->>'name';
 end loop;
 for src in select * from jsonb_array_elements(p_contacts) loop
  insert into public.contacts(workspace_id,property_id,name,company,category,phone,email,availability,rate,notes)
  values(p_workspace,(select id from public.properties where workspace_id=p_workspace and name=src->>'property_name' limit 1),src->>'name',src->>'company',src->>'category',src->>'phone',src->>'email',src->>'availability',src->>'rate',src->>'notes');
 end loop;
 update public.workspaces set source_seeded_at=now() where id=p_workspace;
end $$;

create or replace function public.configure_property(p_workspace uuid,p_property uuid,p_updates jsonb) returns public.properties language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare prop public.properties;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_property::text,0));
 select * into prop from public.properties where id=p_property and workspace_id=p_workspace for update;
 if not found then raise exception 'Property not found'; end if;
 if p_updates ? 'shared' and not (p_updates->>'shared')::boolean then
  if exists(select 1 from public.reservations where property_id=p_property and unit_id is not null and status='confirmed' and check_out>current_date) or exists(select 1 from public.feeds where property_id=p_property and unit_id is not null) then raise exception 'CONFLICT: Resolve room reservations and feeds before disabling room rentals'; end if;
 end if;
 update public.properties set name=coalesce(p_updates->>'name',name),location=coalesce(p_updates->>'location',location),shared=coalesce((p_updates->>'shared')::boolean,shared) where id=p_property returning * into prop;
 return prop;
end $$;

create or replace function public.create_calendar_feed(p_workspace uuid,p_property uuid,p_unit uuid,p_channel text,p_label text,p_url text) returns public.feeds language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare prop public.properties; result public.feeds;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_property::text,0));
 select * into prop from public.properties where id=p_property and workspace_id=p_workspace;
 if not found then raise exception 'Property not found'; end if;
 if p_unit is not null and (not prop.shared or not exists(select 1 from public.units where id=p_unit and property_id=p_property)) then raise exception 'Invalid room selection'; end if;
 insert into public.feeds(workspace_id,property_id,unit_id,channel,label,url) values(p_workspace,p_property,p_unit,p_channel,p_label,p_url) returning * into result;
 return result;
end $$;
