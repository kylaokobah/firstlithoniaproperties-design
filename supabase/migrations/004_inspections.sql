-- Apply after 001–003. Inspector accounts have access only to assigned inspections.
create table public.inspector_members (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces on delete cascade,
 user_id uuid unique references auth.users(id) on delete set null,
 email text not null check(email=lower(trim(email)) and position('@' in email)>1), name text not null check(length(trim(name)) between 1 and 150),
 active boolean not null default true, created_at timestamptz not null default now(), unique(workspace_id,email)
);
create table public.property_inspections (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,unit_id uuid references public.units on delete restrict,
 cleaning_visit_id uuid references public.cleaning_visits on delete restrict,inspector_id uuid not null references public.inspector_members on delete restrict,
 property_name text not null,property_location text not null default '',unit_name text not null default '',inspector_name text not null,
 scheduled_date date not null,start_time text not null,end_time text not null default '',
 status text not null default 'scheduled' check(status in ('scheduled','in_progress','submitted','approved','needs_revisit','cancelled')),
 instructions text not null default '',checklist jsonb not null,responses jsonb not null default '[]',inspector_notes text not null default '',
 submitted_at timestamptz,review_notes text not null default '',reviewed_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 check(end_time='' or (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and end_time>start_time)),
 check(jsonb_typeof(checklist)='array' and jsonb_array_length(checklist) between 1 and 100),
 check(jsonb_typeof(responses)='array' and jsonb_array_length(responses)<=100)
);
create index inspections_schedule on public.property_inspections(workspace_id,scheduled_date,start_time);
create index inspections_assignee on public.property_inspections(inspector_id,scheduled_date);
create table public.inspection_files (
 id uuid primary key default gen_random_uuid(),inspection_id uuid not null references public.property_inspections on delete restrict,
 name text not null,mime_type text not null check(mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
 size integer not null check(size between 1 and 10485760),object_path text not null unique,
 uploaded_by uuid not null references auth.users(id) on delete restrict,
 status text not null default 'pending' check(status in ('pending','uploaded')),created_at timestamptz not null default now(),uploaded_at timestamptz
);
create table public.inspection_submissions (
 id uuid primary key default gen_random_uuid(),inspection_id uuid not null references public.property_inspections on delete restrict,
 version integer not null,submitted_by uuid not null references auth.users(id) on delete restrict,
 checklist jsonb not null,responses jsonb not null,inspector_notes text not null default '',file_ids uuid[] not null,created_at timestamptz not null default now(),
 unique(inspection_id,version)
);

-- Security-definer scope predicates avoid recursive RLS when traversing assignments.
create or replace function public.can_read_inspection(p_id uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.property_inspections i join public.workspaces w on w.id=i.workspace_id
 left join public.inspector_members m on m.id=i.inspector_id
 where i.id=p_id and (w.owner_id=auth.uid() or (m.active and m.user_id=auth.uid())));
$$;
revoke all on function public.can_read_inspection(uuid) from public,anon;
grant execute on function public.can_read_inspection(uuid) to authenticated;
alter table public.inspector_members enable row level security;
alter table public.property_inspections enable row level security;
alter table public.inspection_files enable row level security;
alter table public.inspection_submissions enable row level security;
create policy inspection_member_read on public.inspector_members for select to authenticated using(
 (active and user_id=auth.uid()) or exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()));
create policy inspection_job_read on public.property_inspections for select to authenticated using(public.can_read_inspection(id));
-- Object keys and pending uploads are not browser-readable. Metadata comes through checked routes.
revoke all on public.inspector_members,public.property_inspections,public.inspection_files,public.inspection_submissions from anon,authenticated;
grant select on public.inspector_members,public.property_inspections to authenticated;
grant all on public.inspector_members,public.property_inspections,public.inspection_files,public.inspection_submissions to service_role;

-- All legacy bootstrap calls now go through the owner-verified server.
revoke execute on function public.bootstrap_workspace() from authenticated;
create or replace function public.bootstrap_owner_workspace(p_owner uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare wid uuid; pid uuid; lid uuid;
begin
 if p_owner is null then raise exception 'Owner required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 if exists(select 1 from public.inspector_members where user_id=p_owner and active) then raise exception 'Inspector cannot create an owner workspace'; end if;
 select id into wid from public.workspaces where owner_id=p_owner;
 if wid is not null then return wid; end if;
 insert into public.workspaces(owner_id) values(p_owner) returning id into wid;
 insert into public.properties(workspace_id,name,location,bedrooms,bathrooms,color) values(wid,'Piedmont','Midtown, Atlanta',2,2.5,'#507367') returning id into pid;
 insert into public.properties(workspace_id,name,location,bedrooms,bathrooms,color,shared) values(wid,'Lawton','West End, Atlanta',3,2,'#9b704c',true) returning id into lid;
 insert into public.units(property_id,name) values(lid,'Room 1'),(lid,'Room 2'),(lid,'Room 3');
 return wid;
end $$;
revoke all on function public.bootstrap_owner_workspace(uuid) from public,anon,authenticated;
grant execute on function public.bootstrap_owner_workspace(uuid) to service_role;

create or replace function public.bind_inspector(p_user uuid,p_email text) returns public.inspector_members language plpgsql security definer set search_path=public as $$
declare m public.inspector_members;
begin
 if p_user is null or p_email is null then raise exception 'INSPECTION: Verified account required'; end if;
 if exists(select 1 from public.workspaces where owner_id=p_user) then raise exception 'INSPECTION: Owner accounts cannot bind as inspectors'; end if;
 -- Email confirmation is checked by getUser in the server; auth.users is checked here too.
 if not exists(select 1 from auth.users where id=p_user and lower(email)=lower(trim(p_email)) and email_confirmed_at is not null) then raise exception 'INSPECTION: Confirm the inspector email first'; end if;
 if (select count(*) from public.inspector_members where email=lower(trim(p_email)) and active)<>1 then raise exception 'INSPECTION: Inspector access has not been approved'; end if;
 select * into m from public.inspector_members where email=lower(trim(p_email)) and active for update;
 if m.user_id is not null and m.user_id<>p_user then raise exception 'INSPECTION: Inspector account binding does not match'; end if;
 update public.inspector_members set user_id=p_user where id=m.id returning * into m;
 return m;
end $$;
revoke all on function public.bind_inspector(uuid,text) from public,anon,authenticated;
grant execute on function public.bind_inspector(uuid,text) to service_role;

create or replace function public.check_inspection_record() returns trigger language plpgsql set search_path=public as $$
declare p public.properties; m public.inspector_members; c public.cleaning_visits;
begin
 select * into p from public.properties where id=new.property_id and workspace_id=new.workspace_id;
 if not found then raise exception 'INSPECTION: Select a property in this workspace'; end if;
 select * into m from public.inspector_members where id=new.inspector_id and workspace_id=new.workspace_id;
 if not found then raise exception 'INSPECTION: Select an inspector in this workspace'; end if;
 if tg_op='INSERT' or new.inspector_id is distinct from old.inspector_id then
  if not m.active then raise exception 'INSPECTION: Select an active inspector'; end if;
 end if;
 if new.unit_id is not null and not exists(select 1 from public.units where id=new.unit_id and property_id=p.id) then raise exception 'INSPECTION: Select a room belonging to this property'; end if;
 if new.cleaning_visit_id is not null then
  select * into c from public.cleaning_visits where id=new.cleaning_visit_id and workspace_id=new.workspace_id and property_id=new.property_id;
  if not found or (new.unit_id is not null and c.unit_id is not null and new.unit_id<>c.unit_id) then raise exception 'INSPECTION: Select a matching cleaning visit'; end if;
  if new.scheduled_date<c.service_date or (new.scheduled_date=c.service_date and new.start_time<coalesce(nullif(c.end_time,''),c.start_time)) then raise exception 'INSPECTION: Schedule the inspection after the linked cleaning visit'; end if;
 end if;
 if tg_op='UPDATE' and (new.workspace_id<>old.workspace_id or new.property_id<>old.property_id or new.unit_id is distinct from old.unit_id) then raise exception 'INSPECTION: Property and room cannot be reassigned'; end if;
 new.property_name=p.name;new.property_location=p.location;new.unit_name=coalesce((select name from public.units where id=new.unit_id),'Whole property');new.inspector_name=m.name;
 perform public.validate_inspection_responses(new.checklist,new.responses,false);
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger inspection_scope before insert or update on public.property_inspections for each row execute function public.check_inspection_record();

create or replace function public.validate_inspection_responses(p_checklist jsonb,p_responses jsonb,p_complete boolean) returns void language plpgsql immutable set search_path=public as $$
declare item jsonb; response jsonb; ids text[]:='{}';
begin
 if jsonb_typeof(p_checklist) is distinct from 'array' or jsonb_typeof(p_responses) is distinct from 'array' then raise exception 'INSPECTION: Invalid checklist'; end if;
 if jsonb_array_length(p_checklist)<1 or jsonb_array_length(p_checklist)>100 or jsonb_array_length(p_responses)>100 then raise exception 'INSPECTION: Invalid checklist'; end if;
 for item in select * from jsonb_array_elements(p_checklist) loop
  if jsonb_typeof(item) is distinct from 'object' then raise exception 'INSPECTION: Invalid checklist item'; end if;
  if jsonb_typeof(item->'id') is distinct from 'string' or coalesce(item->>'id','')!~'^[A-Za-z0-9_-]{1,80}$' or jsonb_typeof(item->'label') is distinct from 'string' or length(trim(coalesce(item->>'label','')))<1 or length(item->>'label')>300 or jsonb_typeof(item->'required') is distinct from 'boolean' or jsonb_typeof(item->'section') is distinct from 'string' or length(item->>'section')>120 or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','label','section','required')) then raise exception 'INSPECTION: Invalid checklist item'; end if;
  if item->>'id'=any(ids) then raise exception 'INSPECTION: Duplicate checklist item'; end if;ids=array_append(ids,item->>'id');
 end loop;
 ids:='{}';
 for response in select * from jsonb_array_elements(p_responses) loop
  if jsonb_typeof(response) is distinct from 'object' then raise exception 'INSPECTION: Invalid checklist response'; end if;
  if jsonb_typeof(response->'item_id') is distinct from 'string' or coalesce(response->>'result','') not in ('pass','issue','not_applicable') or jsonb_typeof(response->'notes') is distinct from 'string' or length(response->>'notes')>2000 or exists(select 1 from jsonb_object_keys(response) k where k not in ('item_id','result','notes')) then raise exception 'INSPECTION: Invalid checklist response'; end if;
  if response->>'item_id'=any(ids) or not exists(select 1 from jsonb_array_elements(p_checklist) x where x->>'id'=response->>'item_id') then raise exception 'INSPECTION: Invalid or duplicate checklist response'; end if;
  if response->>'result' in ('issue','not_applicable') and length(trim(response->>'notes'))=0 then raise exception 'INSPECTION: Add a note for issues or not-applicable answers'; end if;
  ids=array_append(ids,response->>'item_id');
 end loop;
 if p_complete and exists(select 1 from jsonb_array_elements(p_checklist) x where (x->>'required')::boolean and not (x->>'id'=any(ids))) then raise exception 'INSPECTION: Answer every required checklist item'; end if;
end $$;
revoke all on function public.validate_inspection_responses(jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.validate_inspection_responses(jsonb,jsonb,boolean) to service_role;

create or replace function public.save_inspection_checklist(p_inspection uuid,p_actor uuid,p_responses jsonb,p_notes text) returns public.property_inspections language plpgsql security definer set search_path=public as $$
declare i public.property_inspections;
begin
 select * into i from public.property_inspections where id=p_inspection for update;
 if not found or not exists(select 1 from public.inspector_members where id=i.inspector_id and user_id=p_actor and active) then raise exception 'INSPECTION: Inspection not assigned to this inspector'; end if;
 if i.status not in ('scheduled','in_progress','needs_revisit') then raise exception 'INSPECTION_CONFLICT: This inspection is read-only'; end if;
 perform public.validate_inspection_responses(i.checklist,p_responses,false);
 if length(coalesce(p_notes,''))>4000 then raise exception 'INSPECTION: Inspector notes are too long'; end if;
 update public.property_inspections set responses=p_responses,inspector_notes=coalesce(p_notes,''),status=case when status='scheduled' then 'in_progress' else status end where id=i.id returning * into i;
 return i;
end $$;
revoke all on function public.save_inspection_checklist(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.save_inspection_checklist(uuid,uuid,jsonb,text) to service_role;

create or replace function public.submit_inspection(p_inspection uuid,p_actor uuid,p_responses jsonb,p_notes text) returns public.property_inspections language plpgsql security definer set search_path=public as $$
declare i public.property_inspections; file_ids uuid[]; last_submit timestamptz; next_version integer;
begin
 select * into i from public.property_inspections where id=p_inspection for update;
 if not found or not exists(select 1 from public.inspector_members where id=i.inspector_id and user_id=p_actor and active) then raise exception 'INSPECTION: Inspection not assigned to this inspector'; end if;
 if i.status='submitted' and i.responses=p_responses and i.inspector_notes=coalesce(p_notes,'') then return i; end if;
 if i.status not in ('scheduled','in_progress','needs_revisit') then raise exception 'INSPECTION_CONFLICT: This inspection is read-only'; end if;
 if i.cleaning_visit_id is not null and not exists(select 1 from public.cleaning_visits where id=i.cleaning_visit_id and status='completed') then raise exception 'INSPECTION: The linked cleaning must be marked completed before submitting the post-cleaning inspection'; end if;
 perform public.validate_inspection_responses(i.checklist,p_responses,true);
 if length(coalesce(p_notes,''))>4000 then raise exception 'INSPECTION: Inspector notes are too long'; end if;
 select max(created_at),coalesce(max(version),0)+1 into last_submit,next_version from public.inspection_submissions where inspection_id=i.id;
 select array_agg(id order by created_at) into file_ids from public.inspection_files where inspection_id=i.id and status='uploaded';
 if file_ids is null or not exists(select 1 from public.inspection_files where inspection_id=i.id and status='uploaded' and uploaded_by=p_actor and (last_submit is null or (created_at>last_submit and uploaded_at>last_submit))) then raise exception 'INSPECTION: Upload your completed checklist for this submission first'; end if;
 insert into public.inspection_submissions(inspection_id,version,submitted_by,checklist,responses,inspector_notes,file_ids) values(i.id,next_version,p_actor,i.checklist,p_responses,coalesce(p_notes,''),file_ids);
 update public.property_inspections set responses=p_responses,inspector_notes=coalesce(p_notes,''),status='submitted',submitted_at=clock_timestamp(),reviewed_at=null,review_notes='' where id=i.id returning * into i;
 return i;
end $$;
revoke all on function public.submit_inspection(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.submit_inspection(uuid,uuid,jsonb,text) to service_role;

create or replace function public.review_inspection(p_workspace uuid,p_inspection uuid,p_decision text,p_notes text) returns public.property_inspections language plpgsql security definer set search_path=public as $$
declare i public.property_inspections;
begin
 select * into i from public.property_inspections where id=p_inspection and workspace_id=p_workspace for update;
 if not found then raise exception 'INSPECTION: Inspection not found'; end if;
 if i.status<>'submitted' then raise exception 'INSPECTION_CONFLICT: Only a submitted inspection can be reviewed'; end if;
 if p_decision not in ('approved','needs_revisit') or length(coalesce(p_notes,''))>4000 or (p_decision='needs_revisit' and length(trim(coalesce(p_notes,'')))=0) then raise exception 'INSPECTION: Choose a review decision and add revisit instructions when needed'; end if;
 update public.property_inspections set status=p_decision,review_notes=coalesce(p_notes,''),reviewed_at=clock_timestamp() where id=i.id returning * into i;return i;
end $$;
revoke all on function public.review_inspection(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_inspection(uuid,uuid,text,text) to service_role;

create or replace function public.finalize_inspection_file(p_file uuid,p_actor uuid) returns public.inspection_files language plpgsql security definer set search_path=public as $$
declare f public.inspection_files; i public.property_inspections;
begin
 select * into f from public.inspection_files where id=p_file;
 if not found then raise exception 'INSPECTION: File not found'; end if;
 select * into i from public.property_inspections where id=f.inspection_id for update;
 if f.uploaded_by<>p_actor or not exists(select 1 from public.inspector_members where id=i.inspector_id and user_id=p_actor and active) then raise exception 'INSPECTION: File is not assigned to this inspector'; end if;
 if f.status='uploaded' then return f; end if;
 if i.status not in ('scheduled','in_progress','needs_revisit') then raise exception 'INSPECTION_CONFLICT: This inspection is read-only'; end if;
 update public.inspection_files set status='uploaded',uploaded_at=coalesce(uploaded_at,clock_timestamp()) where id=f.id returning * into f;return f;
end $$;
revoke all on function public.finalize_inspection_file(uuid,uuid) from public,anon,authenticated;
grant execute on function public.finalize_inspection_file(uuid,uuid) to service_role;

create or replace function public.keep_inspection_submission() returns trigger language plpgsql set search_path=public as $$
begin raise exception 'INSPECTION: Submitted checklist versions are immutable'; end $$;
create trigger inspection_submission_immutable before update or delete on public.inspection_submissions for each row execute function public.keep_inspection_submission();
create or replace function public.keep_inspection_file() returns trigger language plpgsql set search_path=public as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.inspection_submissions where old.id=any(file_ids)) then raise exception 'INSPECTION: Submitted evidence cannot be deleted'; end if;
  return old;
 end if;
 if new.inspection_id<>old.inspection_id or new.object_path<>old.object_path or new.uploaded_by<>old.uploaded_by or new.name<>old.name or new.mime_type<>old.mime_type or new.size<>old.size or (old.status='uploaded' and (new.status<>old.status or new.uploaded_at is distinct from old.uploaded_at)) then raise exception 'INSPECTION: Uploaded evidence identity is immutable'; end if;
 return new;
end $$;
create trigger inspection_file_immutable before update or delete on public.inspection_files for each row execute function public.keep_inspection_file();

-- Private bucket: no anonymous/authenticated Storage policies. Signed URLs are issued by checked server routes.
do $$begin
 if to_regclass('storage.buckets') is not null then
  insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('inspection-checklists','inspection-checklists',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
  on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;
 end if;
 if to_regclass('storage.objects') is not null then
  execute 'create policy inspection_bucket_route_only on storage.objects as restrictive for all to anon,authenticated using (bucket_id <> ''inspection-checklists'') with check (bucket_id <> ''inspection-checklists'')';
 end if;
end $$;
