-- Removing a connection releases only its imported internal availability.
-- Keep the connection, tokens and reservation history available for owner review.
alter table public.feeds add column archived_at timestamptz;
alter table public.feeds add constraint feeds_archived_disabled check(archived_at is null or enabled=false);

create or replace function public.archive_calendar_feed(p_workspace uuid,p_feed uuid,p_restore boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare f public.feeds; released integer:=0;
begin
 if p_restore is null then raise exception 'CALENDAR: Choose remove or restore'; end if;
 select * into f from public.feeds where id=p_feed and workspace_id=p_workspace;
 if not found then raise exception 'CALENDAR_NOT_FOUND: Calendar not found'; end if;
 -- Match booking creation and feed snapshot lock order: property, then feed.
 perform pg_advisory_xact_lock(hashtextextended(f.property_id::text,0));
 select * into f from public.feeds where id=p_feed and workspace_id=p_workspace for update;
 if not found then raise exception 'CALENDAR_NOT_FOUND: Calendar not found'; end if;
 if p_restore then
  if f.archived_at is not null then
   update public.feeds set archived_at=null,enabled=false,last_success_at=null,error=null,
    sync_lease_token=null,sync_lease_until=null where id=f.id returning * into f;
  end if;
  -- A restore never revives old reservations. Only a fresh valid snapshot may do so.
 else
  update public.feeds set archived_at=coalesce(archived_at,clock_timestamp()),enabled=false,
   sync_lease_token=null,sync_lease_until=null where id=f.id returning * into f;
  update public.reservations set status='cancelled',updated_at=clock_timestamp()
   where feed_id=f.id and workspace_id=p_workspace and status='confirmed';
  get diagnostics released=row_count;
 end if;
 return jsonb_build_object('feed_id',f.id,'archived_at',f.archived_at,'enabled',f.enabled,
  'released_reservations',released);
end $$;
revoke all on function public.archive_calendar_feed(uuid,uuid,boolean) from public;
