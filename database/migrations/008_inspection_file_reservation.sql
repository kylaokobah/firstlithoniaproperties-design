-- Serialize pending upload reservations with inspection edits and submissions.
-- Counting and inserting in one row-locked transaction prevents concurrent
-- requests from issuing more than 100 upload URLs for one inspection.
create function public.reserve_inspection_file(
 p_inspection uuid,p_actor uuid,p_file uuid,p_name text,p_mime text,p_size integer
) returns public.inspection_files language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare i public.property_inspections; f public.inspection_files; extension text;
begin
 select * into i from public.property_inspections where id=p_inspection for update;
 if not found or not exists(
  select 1 from public.inspector_members where id=i.inspector_id and user_id=p_actor and active
 ) then raise exception 'INSPECTION: Inspection not assigned to this inspector'; end if;
 if i.status not in ('scheduled','in_progress','needs_revisit') then
  raise exception 'INSPECTION_CONFLICT: This inspection is read-only';
 end if;
 if (select count(*) from public.inspection_files where inspection_id=i.id)>=100 then
  raise exception 'INSPECTION_CONFLICT: This inspection has reached its checklist upload limit. Ask the owner to schedule a new inspection.';
 end if;
 extension=case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg'
  when 'image/png' then 'png' when 'image/webp' then 'webp' else null end;
 if p_file is null or p_name is null or length(trim(p_name)) not between 1 and 150
  or position('/' in p_name)>0 or position(chr(92) in p_name)>0 or p_name ~ '[[:cntrl:]]'
  or extension is null or p_size is null or p_size not between 1 and 10485760 then
  raise exception 'INSPECTION: Choose a valid checklist file';
 end if;
 insert into public.inspection_files(id,inspection_id,name,mime_type,size,object_path,uploaded_by)
 values(p_file,i.id,p_name,p_mime,p_size,
  i.workspace_id::text||'/'||i.id::text||'/'||p_file::text||'.'||extension,p_actor)
 returning * into f;
 return f;
end $$;
revoke all on function public.reserve_inspection_file(uuid,uuid,uuid,text,text,integer) from public;
