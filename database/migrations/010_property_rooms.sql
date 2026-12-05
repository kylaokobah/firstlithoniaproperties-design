-- Room setup is one property-scoped transaction. Existing room IDs and history remain intact.
create or replace function public.save_property_rooms(
 p_workspace uuid,p_property uuid,p_updates jsonb,p_rooms jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare prop public.properties; item jsonb; room_id uuid; room_name text; new_count integer; total_count integer; affected integer;
begin
 if p_updates is null or jsonb_typeof(p_updates)<>'object' then
  raise exception 'ROOMS: Choose valid property fields';
 end if;
 if exists(select 1 from jsonb_object_keys(p_updates) k where k not in ('name','location','shared')) then
  raise exception 'ROOMS: Choose valid property fields';
 end if;
 if p_updates ? 'name' and (jsonb_typeof(p_updates->'name')<>'string' or length(trim(p_updates->>'name')) not between 1 and 100) then raise exception 'ROOMS: Enter a property name of 1 to 100 characters'; end if;
 if p_updates ? 'location' and (jsonb_typeof(p_updates->'location')<>'string' or length(p_updates->>'location')>200) then raise exception 'ROOMS: Enter a location of at most 200 characters'; end if;
 if p_updates ? 'shared' and jsonb_typeof(p_updates->'shared')<>'boolean' then raise exception 'ROOMS: Choose a valid rental mode'; end if;
 if p_rooms is null or jsonb_typeof(p_rooms)<>'array' then raise exception 'ROOMS: Enter a valid list of rooms'; end if;
 if jsonb_array_length(p_rooms)>30 then raise exception 'ROOMS: Save at most 30 rooms at a time'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_property::text,0));
 select * into prop from public.properties where id=p_property and workspace_id=p_workspace for update;
 if not found then raise exception 'ROOMS_NOT_FOUND: Property not found'; end if;
 if prop.rental_type<>'furnished' then raise exception 'ROOMS: Room reservations require a furnished property'; end if;

 for item in select value from jsonb_array_elements(p_rooms) loop
  if jsonb_typeof(item)<>'object' then raise exception 'ROOMS: Enter a valid room'; end if;
  if not(item ? 'id') or not(item ? 'name')
     or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','name'))
     or jsonb_typeof(item->'id')<>'string' or jsonb_typeof(item->'name')<>'string'
     or (item->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or length(trim(item->>'name')) not between 1 and 80 then
   raise exception 'ROOMS: Give each room a valid identity and name of 1 to 80 characters';
  end if;
  if exists(select 1 from public.units where id=(item->>'id')::uuid and property_id<>p_property) then raise exception 'ROOMS_NOT_FOUND: Room not found in this property'; end if;
 end loop;
 if (select count(*) from jsonb_array_elements(p_rooms))<>(select count(distinct (value->>'id')::uuid) from jsonb_array_elements(p_rooms)) then raise exception 'ROOMS: A room may appear only once'; end if;
 if exists(
  select 1 from (
   select lower(trim(u.name)) as name from public.units u where u.property_id=p_property
    and not exists(select 1 from jsonb_array_elements(p_rooms) r where (r->>'id')::uuid=u.id)
   union all select lower(trim(value->>'name')) from jsonb_array_elements(p_rooms)
  ) final_names group by name having count(*)>1
 ) then raise exception 'ROOMS_CONFLICT: Room names must be unique within this property'; end if;
 select count(*) into new_count from jsonb_array_elements(p_rooms) r where not exists(select 1 from public.units u where u.id=(r->>'id')::uuid);
 select count(*)+new_count into total_count from public.units where property_id=p_property;
 if total_count>30 then raise exception 'ROOMS_CONFLICT: A property can have at most 30 rooms'; end if;
 if new_count>0 and not coalesce((p_updates->>'shared')::boolean,prop.shared) then raise exception 'ROOMS: Allow individual room reservations before adding rooms'; end if;
 if coalesce((p_updates->>'shared')::boolean,prop.shared) and total_count=0 then raise exception 'ROOMS: Add at least one room before enabling individual room reservations'; end if;
 if not coalesce((p_updates->>'shared')::boolean,prop.shared) and prop.shared then
  if exists(select 1 from public.reservations where property_id=p_property and unit_id is not null and status='confirmed' and check_out>(clock_timestamp() at time zone 'America/New_York')::date)
     or exists(select 1 from public.feeds where property_id=p_property and unit_id is not null and archived_at is null) then
   raise exception 'ROOMS_CONFLICT: Resolve future room stays and remove room calendar connections before turning off room reservations';
  end if;
 end if;
 update public.properties set name=coalesce(trim(p_updates->>'name'),name),location=coalesce(trim(p_updates->>'location'),location),
  shared=coalesce((p_updates->>'shared')::boolean,shared) where id=p_property returning * into prop;
 -- Stage names privately so swapping two existing names does not trip the older immediate unique constraint.
 for item in select value from jsonb_array_elements(p_rooms) loop
  update public.units set name='__cohost_pending_'||gen_random_uuid()::text where id=(item->>'id')::uuid and property_id=p_property;
 end loop;
 for item in select value from jsonb_array_elements(p_rooms) loop
  room_id:=(item->>'id')::uuid; room_name:=trim(item->>'name');
  insert into public.units(id,property_id,name) values(room_id,p_property,room_name)
   on conflict(id) do update set name=excluded.name where public.units.property_id=p_property;
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'ROOMS_NOT_FOUND: Room not found in this property'; end if;
 end loop;
 return jsonb_build_object('property',to_jsonb(prop),'units',coalesce((select jsonb_agg(to_jsonb(u) order by u.name,u.id) from public.units u where u.property_id=p_property),'[]'::jsonb));
end $$;

create or replace function public.rename_property_room(p_workspace uuid,p_room uuid,p_name text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare property_id uuid; result jsonb;
begin
 select u.property_id into property_id from public.units u join public.properties p on p.id=u.property_id where u.id=p_room and p.workspace_id=p_workspace;
 if not found then raise exception 'ROOMS_NOT_FOUND: Room not found'; end if;
 result:=public.save_property_rooms(p_workspace,property_id,'{}'::jsonb,jsonb_build_array(jsonb_build_object('id',p_room,'name',p_name)));
 return (select value from jsonb_array_elements(result->'units') where (value->>'id')::uuid=p_room);
end $$;
revoke all on function public.save_property_rooms(uuid,uuid,jsonb,jsonb),public.rename_property_room(uuid,uuid,text) from public;
