-- Local operational metadata does not update Airbnb or Vrbo. Availability remains
-- an all-day date interval; the checkout-time note cannot extend booked nights.
alter table public.reservations
 add column reservation_url text not null default '',
 add column reservation_url_source text,
 add column late_checkout_time text,
 add column platform_checkout_updated boolean not null default false,
 add constraint reservations_link_length check(length(reservation_url)<=2000),
 add constraint reservations_link_source check((reservation_url='' and reservation_url_source is null) or (reservation_url<>'' and reservation_url_source is not null and reservation_url_source in ('manual','calendar'))),
 add constraint reservations_link_https check(reservation_url='' or (reservation_url ~ '^https://(www\.)?(airbnb\.com|vrbo\.com|homeaway\.com)/' and reservation_url !~ '[[:cntrl:][:space:]]')),
 add constraint reservations_late_checkout_time check(late_checkout_time is null or (late_checkout_time ~ '^(0[0-9]|1[0-3]):[0-5][0-9]$' and late_checkout_time>'00:00') or late_checkout_time='14:00'),
 add constraint reservations_platform_checkout_confirmation check(not platform_checkout_updated or (late_checkout_time is not null and channel in ('airbnb','vrbo'))),
 add constraint reservations_late_checkout_guest check(channel<>'owner' or late_checkout_time is null);

-- A changed date or cancellation invalidates a previously agreed checkout time.
-- A new time can be deliberately confirmed in one metadata update after the
-- coordinator has separately changed the booking platform.
create function public.check_reservation_operations() returns trigger
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
 if new.check_in is distinct from old.check_in or new.check_out is distinct from old.check_out or new.status='cancelled' then
  new.late_checkout_time=null;new.platform_checkout_updated=false;
 end if;
 return new;
end $$;
create trigger reservation_operations_before_update before update on public.reservations
 for each row execute function public.check_reservation_operations();
revoke all on function public.check_reservation_operations() from public;

-- Preserve the existing lease, property lock and two-snapshot disappearance
-- protections. Calendar links enrich existing records without replacing a
-- coordinator-entered link or clearing a link absent from a later feed.
create or replace function public.apply_feed_snapshot(p_feed uuid,p_events jsonb,p_lease uuid) returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare f public.feeds; e jsonb; count_events integer:=0; booking_link text;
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
  booking_link:=coalesce(e->>'reservation_url','');
  if booking_link<>'' and (length(booking_link)>2000 or booking_link !~ '^https://(www\.)?(airbnb\.com|vrbo\.com|homeaway\.com)/' or booking_link ~ '[[:cntrl:][:space:]]' or (f.channel='airbnb' and booking_link !~ '^https://(www\.)?airbnb\.com/') or (f.channel='vrbo' and booking_link !~ '^https://(www\.)?(vrbo\.com|homeaway\.com)/')) then raise exception 'Invalid booking link';end if;
  insert into public.reservations(workspace_id,property_id,unit_id,guest_name,check_in,check_out,channel,status,feed_id,external_uid,missed_count,reservation_url,reservation_url_source)
  values(f.workspace_id,f.property_id,f.unit_id,'Channel reservation',(e->>'start')::date,(e->>'end')::date,f.channel,case when e->>'cancelled'='true' then 'cancelled' else 'confirmed' end,f.id,e->>'uid',0,booking_link,case when booking_link='' then null else 'calendar' end)
  on conflict(feed_id,external_uid) do update set check_in=excluded.check_in,check_out=excluded.check_out,status=excluded.status,missed_count=0,updated_at=now(),
   reservation_url=case when public.reservations.reservation_url_source='manual' or excluded.reservation_url='' then public.reservations.reservation_url else excluded.reservation_url end,
   reservation_url_source=case when public.reservations.reservation_url_source='manual' or excluded.reservation_url='' then public.reservations.reservation_url_source else excluded.reservation_url_source end;
  count_events:=count_events+1;
 end loop;
 -- Two complete successful snapshots are required before a disappeared event is released.
 update public.reservations r set missed_count=missed_count+1,updated_at=now(),status=case when missed_count+1>=2 then 'cancelled' else status end
 where r.feed_id=f.id and r.status='confirmed' and not exists(select 1 from jsonb_array_elements(p_events) AS snapshot_event(value) where snapshot_event.value->>'uid'=r.external_uid);
 if f.sync_lease_until<=clock_timestamp() then raise exception 'Sync lease expired before commit'; end if;
 update public.feeds set last_success_at=clock_timestamp(),error=null,sync_lease_token=null,sync_lease_until=null where id=f.id;
 return count_events;
end $$;

