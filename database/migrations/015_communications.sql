-- Sales prospects are separate from property vendors. No email is sent by this migration.
create table public.communication_settings (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null unique references public.workspaces on delete cascade,
 company_name text not null default 'First Lithonia Properties' check(length(trim(company_name)) between 1 and 160),
 sender_name text not null default '' check(length(sender_name)<=160),sender_email text not null default '' check(length(sender_email)<=254),phone text not null default '' check(length(phone)<=80),
 website text not null default '' check(length(website)<=2000),postal_address text not null default '' check(length(postal_address)<=500),
 brand_tone text not null default 'Warm, concise, composed and professional. Specific to the recipient; one clear next step. No pressure, hype, invented familiarity or unsupported claims.' check(length(brand_tone)<=4000),
 signature text not null default 'First Lithonia Properties' check(length(signature)<=2000),company_facts text not null default '' check(length(company_facts)<=12000),guest_rules text not null default '' check(length(guest_rules)<=12000),
 cadence jsonb not null default '{"active":false,"auto_enroll":false,"steps":[]}'::jsonb check(jsonb_typeof(cadence)='object'),
 reply_target numeric not null default 4 check(reply_target between 0 and 100),positive_target numeric not null default 1.5 check(positive_target between 0 and 100),opportunity_target numeric not null default 0.75 check(opportunity_target between 0 and 100),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create table public.sales_contacts (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 first_name text not null check(length(trim(first_name)) between 1 and 100),last_name text not null default '' check(length(last_name)<=100),email text not null check(length(email)<=254 and email=lower(trim(email)) and email~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 company text not null default '' check(length(company)<=200),role text not null default '' check(length(role)<=160),
 audience text not null default 'corporate_housing' check(audience in ('corporate_housing','relocation','staffing','insurance_housing','other')),
 relationship text not null default 'cold' check(relationship in ('cold','warm','client')),
 status text not null default 'active' check(status in ('active','replied','do_not_contact','unsubscribed','bounced')),
 stage text not null default 'new' check(stage in ('new','contacted','engaged','qualified','client','closed')),
 source text not null default '' check(length(source)<=500),notes text not null default '' check(length(notes)<=4000),outreach_approved boolean not null default false,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),unique(workspace_id,email)
);
create table public.communication_resources (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 filename text not null check(length(trim(filename)) between 1 and 180),content_type text not null check(content_type in ('application/pdf','image/png','image/jpeg')),
 size_bytes integer not null check(size_bytes between 1 and 5242880),blob_pathname text not null unique check(length(blob_pathname) between 1 and 1000),active boolean not null default true,status text not null default 'pending' check(status in ('pending','uploaded')),uploaded_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create table public.sales_templates (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 name text not null check(length(trim(name)) between 1 and 160),audience text not null default 'all' check(audience in ('all','corporate_housing','relocation','staffing','insurance_housing','other')),
 kind text not null check(kind in ('introduction','follow_up','resource','close_loop')),
 subject text not null check(length(trim(subject)) between 1 and 240 and position(chr(10) in subject)=0 and position(chr(13) in subject)=0),body text not null check(length(trim(body)) between 1 and 12000),
 active boolean not null default true,approved boolean not null default false,version integer not null default 1 check(version>0),
 resource_url text not null default '' check(length(resource_url)<=2000),resource_label text not null default '' check(length(resource_label)<=160),attachment_id uuid references public.communication_resources on delete restrict,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create table public.sales_enrollments (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,contact_id uuid not null references public.sales_contacts on delete restrict,
 status text not null default 'active' check(status in ('active','paused','completed','stopped')),started_at timestamptz not null default clock_timestamp(),cadence_snapshot jsonb not null check(jsonb_typeof(cadence_snapshot)='object'),stop_reason text not null default '' check(length(stop_reason)<=500),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create unique index sales_one_running_cadence on public.sales_enrollments(contact_id) where status in ('active','paused');
create table public.sales_messages (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 contact_id uuid not null references public.sales_contacts on delete restrict,enrollment_id uuid not null references public.sales_enrollments on delete restrict,
 recipient_email text not null check(length(recipient_email)<=254 and recipient_email~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),recipient_name text not null,recipient_company text not null,
 recipient_relationship text not null check(recipient_relationship in ('cold','warm','client')),recipient_audience text not null check(recipient_audience in ('corporate_housing','relocation','staffing','insurance_housing','other')),
 step_id text not null check(length(step_id) between 1 and 80),step_index integer not null check(step_index between 0 and 9),
 template_id uuid not null references public.sales_templates on delete restrict,template_version integer not null check(template_version>0),template_name text not null,
 subject text not null check(length(trim(subject)) between 1 and 240 and position(chr(10) in subject)=0 and position(chr(13) in subject)=0),body text not null check(length(trim(body)) between 1 and 16000),resource_url text not null default '',resource_label text not null default '',attachment_id uuid references public.communication_resources on delete restrict,
 status text not null default 'draft' check(status in ('draft','sent_manual','sent','cancelled','failed','sending')),
 due_at timestamptz not null,sent_at timestamptz,delivered_at timestamptz,delivery_method text check(delivery_method in ('manual','provider')),provider_message_id text,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),unique(enrollment_id,step_id),
 check((status in ('sent_manual','sent'))=(sent_at is not null)),check(delivered_at is null or (status='sent' and delivery_method='provider')),
 check(status<>'sent_manual' or (delivery_method='manual' and delivered_at is null)),check(status<>'sent' or delivery_method='provider')
);
create table public.sales_replies (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 contact_id uuid not null references public.sales_contacts on delete restrict,message_id uuid not null references public.sales_messages on delete restrict,
 classification text not null check(classification in ('human','positive','qualified','negative','unsubscribe','out_of_office')),
 received_at timestamptz not null default clock_timestamp(),notes text not null default '' check(length(notes)<=4000),created_at timestamptz not null default clock_timestamp()
);
create table public.property_knowledge (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,property_id uuid not null references public.properties on delete restrict,
 facts text not null default '' check(length(facts)<=12000),policies text not null default '' check(length(policies)<=12000),escalation text not null default '' check(length(escalation)<=6000),confirmed boolean not null default false,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),unique(workspace_id,property_id)
);
create table public.guest_response_drafts (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,property_id uuid references public.properties on delete restrict,
 audience text not null check(audience in ('guest','airbnb_support','vrbo_support','other')),issue text not null check(length(issue)<=200),incoming_message text not null check(length(incoming_message)<=12000),context text not null default '' check(length(context)<=8000),
 subject text not null default '' check(length(subject)<=240),body text not null check(length(trim(body)) between 1 and 16000),
 verification_notes jsonb not null default '[]'::jsonb check(jsonb_typeof(verification_notes)='array'),missing_facts jsonb not null default '[]'::jsonb check(jsonb_typeof(missing_facts)='array'),recommended_action text not null default '' check(length(recommended_action)<=2000),model text not null default '' check(length(model)<=160),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create index sales_contacts_workspace on public.sales_contacts(workspace_id,status);
create index sales_enrollments_workspace on public.sales_enrollments(workspace_id,status);
create index sales_messages_workspace on public.sales_messages(workspace_id,status,due_at);
create index sales_replies_workspace on public.sales_replies(workspace_id,received_at);
create index sales_templates_workspace on public.sales_templates(workspace_id);
create index property_knowledge_workspace on public.property_knowledge(workspace_id);
create index guest_response_drafts_workspace on public.guest_response_drafts(workspace_id,created_at);
create index communication_resources_workspace on public.communication_resources(workspace_id,active);

create function public.communications_snapshot(p_workspace uuid,p_cadence jsonb,p_introduction uuid default null,p_contact uuid default null) returns jsonb language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare step jsonb; snapshot jsonb='[]'::jsonb; template public.sales_templates; alternate public.sales_templates; position integer=0; previous_offset integer=-1;contact_audience text;contact_relationship text;
begin
 if jsonb_typeof(p_cadence)<>'object' or jsonb_typeof(p_cadence->'steps')<>'array' or jsonb_array_length(p_cadence->'steps') not between 1 and 10 then raise exception 'COMMUNICATIONS: Add between 1 and 10 cadence steps'; end if;
 for step in select value from jsonb_array_elements(p_cadence->'steps') loop
  if jsonb_typeof(step)<>'object' or length(step->>'id') not between 1 and 80 or length(step->>'label') not between 1 and 160 or (step->>'day_offset')::integer not between 0 and 180 or (step->>'day_offset')::integer<=previous_offset then raise exception 'COMMUNICATIONS: Cadence steps need distinct increasing day offsets from 0 to 180'; end if;
  select * into template from public.sales_templates where workspace_id=p_workspace and id=case when position=0 and p_introduction is not null then p_introduction else (step->>'template_id')::uuid end;
  if not found or not template.active or not template.approved then raise exception 'COMMUNICATIONS: Review and approve each active template before enrolling contacts'; end if;
  if position=0 and p_introduction is not null and template.kind<>'introduction' then raise exception 'COMMUNICATIONS: Choose an approved introduction variant'; end if;
  if nullif(step->>'alternate_template_id','') is not null and not(position=0 and p_introduction is not null) then
   select * into alternate from public.sales_templates where workspace_id=p_workspace and id=(step->>'alternate_template_id')::uuid;
   if not found or not alternate.active or not alternate.approved or alternate.id=template.id or alternate.kind<>template.kind then raise exception 'COMMUNICATIONS: Choose two distinct approved templates of the same type for an A/B test';end if;
   if alternate.attachment_id is not null and not exists(select 1 from public.communication_resources where id=alternate.attachment_id and workspace_id=p_workspace and active and status='uploaded') then raise exception 'COMMUNICATIONS: Confirm the alternate attachment is uploaded and active before enrolling';end if;
   if p_contact is not null and not(position=0 and p_introduction is not null) and get_byte(decode(replace(p_contact::text,'-',''),'hex'),15)%2=1 then template=alternate;end if;
  end if;
  if p_contact is not null then
   select audience,relationship into contact_audience,contact_relationship from public.sales_contacts where id=p_contact and workspace_id=p_workspace;
   if not found or (template.audience<>'all' and template.audience<>contact_audience) then raise exception 'COMMUNICATIONS: The selected template audience does not match this contact';end if;
  end if;
  if template.attachment_id is not null and not exists(select 1 from public.communication_resources where id=template.attachment_id and workspace_id=p_workspace and active and status='uploaded') then raise exception 'COMMUNICATIONS: Confirm the selected attachment is uploaded and active before enrolling';end if;
  snapshot=snapshot||jsonb_build_array((step-'template_snapshot'-'alternate_template_id')||jsonb_build_object('template_id',template.id,'template_snapshot',jsonb_build_object('id',template.id,'name',template.name,'version',template.version,'subject',template.subject,'body',template.body,'resource_url',template.resource_url,'resource_label',template.resource_label,'attachment_id',template.attachment_id)));
  position=position+1;previous_offset=(step->>'day_offset')::integer;
 end loop;
 if (select count(distinct value->>'id') from jsonb_array_elements(snapshot))<>jsonb_array_length(snapshot) then raise exception 'COMMUNICATIONS: Each cadence step needs a distinct identifier'; end if;
 return jsonb_build_object('active',true,'auto_enroll',coalesce((p_cadence->>'auto_enroll')::boolean,false),'steps',snapshot,'relationship',contact_relationship,'audience',contact_audience);
end $$;

create function public.check_communications_record() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if tg_op='UPDATE' then
  if new.workspace_id is distinct from old.workspace_id then raise exception 'COMMUNICATIONS: Workspace cannot be reassigned'; end if;
  new.created_at=old.created_at;
 end if;
 if tg_table_name='communication_settings' then
  if coalesce((new.cadence->>'active')::boolean,false) then
   if tg_op='INSERT' or new.cadence is distinct from old.cadence then perform public.communications_snapshot(new.workspace_id,new.cadence);end if;
  end if;
 end if;
 if tg_table_name='sales_templates' then
  if new.attachment_id is not null and not exists(select 1 from public.communication_resources where id=new.attachment_id and workspace_id=new.workspace_id and status='uploaded') then raise exception 'COMMUNICATIONS: Select an uploaded attachment in this workspace';end if;
  if tg_op='UPDATE' then new.version=case when (to_jsonb(new)-'version'-'updated_at'-'created_at') is distinct from (to_jsonb(old)-'version'-'updated_at'-'created_at') then old.version+1 else old.version end;end if;
 end if;
 if tg_table_name='sales_contacts' then
  if tg_op='UPDATE' then
   if new.email is distinct from old.email and exists(select 1 from public.sales_messages where contact_id=old.id and status in ('draft','sending','failed')) then raise exception 'COMMUNICATIONS: Stop this contact’s current cadence before changing the recipient email';end if;
  end if;
 end if;
 if tg_table_name in ('sales_enrollments','sales_messages','sales_replies') then
  if not exists(select 1 from public.sales_contacts where id=new.contact_id and workspace_id=new.workspace_id) then raise exception 'COMMUNICATIONS: Select a contact in this workspace';end if;
 end if;
 if tg_table_name='sales_enrollments' then
  if tg_op='UPDATE' then
   if new.contact_id is distinct from old.contact_id or new.cadence_snapshot is distinct from old.cadence_snapshot or new.started_at is distinct from old.started_at then raise exception 'COMMUNICATIONS: Enrollment history cannot be rewritten';end if;
  end if;
 end if;
 if tg_table_name='sales_messages' then
  if not exists(select 1 from public.sales_enrollments where id=new.enrollment_id and workspace_id=new.workspace_id and contact_id=new.contact_id) or not exists(select 1 from public.sales_templates where id=new.template_id and workspace_id=new.workspace_id) then raise exception 'COMMUNICATIONS: Message scope is invalid'; end if;
  if new.attachment_id is not null and not exists(select 1 from public.communication_resources where id=new.attachment_id and workspace_id=new.workspace_id and status='uploaded') then raise exception 'COMMUNICATIONS: Message attachment scope is invalid';end if;
  if tg_op='UPDATE' and (new.contact_id is distinct from old.contact_id or new.enrollment_id is distinct from old.enrollment_id or new.step_id is distinct from old.step_id or new.template_id is distinct from old.template_id or new.template_version is distinct from old.template_version or new.template_name is distinct from old.template_name or new.step_index is distinct from old.step_index or new.due_at is distinct from old.due_at or new.resource_url is distinct from old.resource_url or new.resource_label is distinct from old.resource_label or new.attachment_id is distinct from old.attachment_id or new.recipient_email is distinct from old.recipient_email or new.recipient_name is distinct from old.recipient_name or new.recipient_company is distinct from old.recipient_company or new.recipient_relationship is distinct from old.recipient_relationship or new.recipient_audience is distinct from old.recipient_audience) then raise exception 'COMMUNICATIONS: Message attribution cannot be rewritten'; end if;
  if tg_op='UPDATE' and old.status<>'draft' and (new.subject is distinct from old.subject or new.body is distinct from old.body) then raise exception 'COMMUNICATIONS: Only an unsent draft can be edited'; end if;
 end if;
 if tg_table_name='sales_replies' then
  if not exists(select 1 from public.sales_messages where id=new.message_id and workspace_id=new.workspace_id and contact_id=new.contact_id and status in ('sent','sent_manual') and sent_at<=new.received_at) then raise exception 'COMMUNICATIONS: Log a reply against an actual sent message and valid reply date';end if;
  if new.received_at>clock_timestamp() then raise exception 'COMMUNICATIONS: Reply date cannot be in the future';end if;
 end if;
 if tg_table_name in ('property_knowledge','guest_response_drafts') then
  if new.property_id is not null and not exists(select 1 from public.properties where id=new.property_id and workspace_id=new.workspace_id) then raise exception 'COMMUNICATIONS: Select a property in this workspace';end if;
 end if;
 if tg_table_name='property_knowledge' then
  if tg_op='UPDATE' and new.property_id is distinct from old.property_id then raise exception 'COMMUNICATIONS: Property cannot be reassigned';end if;
 end if;
 if tg_table_name='communication_resources' then
  if (new.status='uploaded') is distinct from (new.uploaded_at is not null) then raise exception 'COMMUNICATIONS: Attachment upload must be verified before use';end if;
  if tg_op='UPDATE' then
   if new.filename is distinct from old.filename or new.content_type is distinct from old.content_type or new.size_bytes is distinct from old.size_bytes or new.blob_pathname is distinct from old.blob_pathname or (old.status='uploaded' and new.status<>'uploaded') then raise exception 'COMMUNICATIONS: Uploaded attachment details cannot be rewritten';end if;
  end if;
 end if;
 if tg_table_name<>'sales_replies' then new.updated_at=clock_timestamp(); end if;
 return new;
end $$;
create trigger communications_settings_check before insert or update on public.communication_settings for each row execute function public.check_communications_record();
create trigger sales_contact_check before insert or update on public.sales_contacts for each row execute function public.check_communications_record();
create trigger sales_template_check before insert or update on public.sales_templates for each row execute function public.check_communications_record();
create trigger sales_enrollment_check before insert or update on public.sales_enrollments for each row execute function public.check_communications_record();
create trigger sales_message_check before insert or update on public.sales_messages for each row execute function public.check_communications_record();
create trigger sales_reply_check before insert on public.sales_replies for each row execute function public.check_communications_record();
create trigger property_knowledge_check before insert or update on public.property_knowledge for each row execute function public.check_communications_record();
create trigger guest_response_draft_check before insert or update on public.guest_response_drafts for each row execute function public.check_communications_record();
create trigger communication_resource_check before insert or update on public.communication_resources for each row execute function public.check_communications_record();

create function public.communications_render(p_value text,p_contact public.sales_contacts,p_settings public.communication_settings) returns text language sql immutable set search_path=pg_catalog,public,pg_temp as $$
 select replace(replace(replace(replace(replace(replace(replace(replace(replace(p_value,'{{first_name}}',p_contact.first_name),'{{last_name}}',p_contact.last_name),'{{company}}',p_contact.company),'{{sender_name}}',p_settings.sender_name),'{{company_name}}',p_settings.company_name),'{{sender_email}}',p_settings.sender_email),'{{phone}}',p_settings.phone),'{{website}}',p_settings.website),'{{signature}}',p_settings.signature)
$$;

create function public.communication_next_due(p_enrollment uuid) returns timestamptz language sql stable set search_path=pg_catalog,public,pg_temp as $$
 select greatest(
  e.started_at+make_interval(days=>((e.cadence_snapshot->'steps'->coalesce(previous.step_index+1,0))->>'day_offset')::integer),
  coalesce(previous.sent_at,e.started_at)+make_interval(days=>((e.cadence_snapshot->'steps'->coalesce(previous.step_index+1,0))->>'day_offset')::integer-coalesce(((e.cadence_snapshot->'steps'->previous.step_index)->>'day_offset')::integer,0))
 ) from public.sales_enrollments e left join lateral (
  select m.step_index,m.sent_at from public.sales_messages m where m.enrollment_id=e.id and m.status in ('sent','sent_manual') order by m.step_index desc limit 1
 ) previous on true where e.id=p_enrollment and not exists(select 1 from public.sales_messages pending where pending.enrollment_id=e.id and pending.status not in ('sent','sent_manual'))
$$;

-- Owner API and future authenticated scheduler share this atomic, idempotent outbox operation.
-- Preparing a draft never claims that email was delivered or sent.
create function public.communications_action(p_workspace uuid,p_action text,p_input jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare settings public.communication_settings; contact public.sales_contacts; enrollment public.sales_enrollments; message public.sales_messages; reply public.sales_replies;
 item jsonb; step jsonb; template jsonb; snapshot jsonb; ids uuid[]; selected_contact_id uuid; enrollment_ids uuid[]='{}'; records jsonb='[]'::jsonb;
 a uuid;b uuid;c uuid;d uuid;e uuid;prepared integer=0;position integer;previous_offset integer;previous_sent timestamptz;due timestamptz;now_at timestamptz=clock_timestamp();status_value text;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace) then raise exception 'COMMUNICATIONS: Workspace not found'; end if;
 if p_action='initialize' then
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text,8274));
  if not exists(select 1 from public.communication_settings where workspace_id=p_workspace) then
   insert into public.sales_templates(workspace_id,name,kind,subject,body) values(p_workspace,'A · Clear placement fit','introduction','A furnished housing contact for your Atlanta placements',E'Hi {{first_name}},\n\nWhen a placement needs housing, the useful first question is usually whether the location, dates and living arrangement fit.\n\nI’m reaching out from {{company_name}} to learn how your team sources furnished housing and where a local property contact could be useful. I can confirm current options against a specific request rather than send you a generic availability claim.\n\nAre you the right person to speak with about temporary housing placements?\n\n{{signature}}') returning id into a;
   insert into public.sales_templates(workspace_id,name,kind,subject,body) values(p_workspace,'B · Start with the placement brief','introduction','A furnished housing contact for your Atlanta placements',E'Hi {{first_name}},\n\nI’m building relationships with coordinators who place people in furnished housing in the Atlanta area.\n\nAt {{company_name}}, I’d like to make the first conversation practical: preferred areas, typical stay length, and whether your requests tend to be for a private room or an entire home. Availability and terms would be confirmed for each placement.\n\nWould a brief housing requirements exchange be useful, or is there someone else I should contact?\n\n{{signature}}') returning id into b;
   insert into public.sales_templates(workspace_id,name,kind,subject,body) values(p_workspace,'Follow-up · Make the brief easier','follow_up','Re: A furnished housing contact for your Atlanta placements',E'Hi {{first_name}},\n\nFollowing up on my introduction from {{company_name}}. If a temporary housing request comes across your desk, dates, number of occupants, preferred location and budget range are enough for us to assess fit and confirm the details.\n\nWhat is the best way for a local housing provider to be considered for your placements?\n\n{{signature}}') returning id into c;
   insert into public.sales_templates(workspace_id,name,kind,subject,body) values(p_workspace,'Resource · Useful requirements check','resource','A quick housing requirements checklist',E'Hi {{first_name}},\n\nA practical housing brief helps avoid several rounds of back-and-forth: arrival and departure dates, number of occupants, preferred area, room versus whole-home preference, budget, and any essential requirements.\n\nIf you have an active or upcoming brief, I can check it against our current options and confirm the relevant facts.\n\nWould you prefer a short property overview or to start with a placement request?\n\n{{signature}}') returning id into d;
   insert into public.sales_templates(workspace_id,name,kind,subject,body) values(p_workspace,'Close the loop · Keep a useful contact','close_loop','Should I keep you as a housing contact?',E'Hi {{first_name}},\n\nI’ll close the loop on this introduction for now. If furnished housing becomes relevant to a future placement, I’d be glad to review the requirements and confirm whether we can help.\n\nShould I keep you as the right contact, or direct future housing information elsewhere?\n\n{{signature}}') returning id into e;
   insert into public.communication_settings(workspace_id,cadence) values(p_workspace,jsonb_build_object('active',false,'auto_enroll',false,'steps',jsonb_build_array(jsonb_build_object('id','introduction','label','Introduction','day_offset',0,'template_id',a,'alternate_template_id',b),jsonb_build_object('id','follow-up','label','Helpful follow-up','day_offset',4,'template_id',c),jsonb_build_object('id','resource','label','Useful requirements resource','day_offset',10,'template_id',d),jsonb_build_object('id','close-loop','label','Close the loop','day_offset',21,'template_id',e))));
  end if;
  return jsonb_build_object('initialized',true);
 end if;
 select * into settings from public.communication_settings where workspace_id=p_workspace for update;
 if not found then raise exception 'COMMUNICATIONS: Open Communications before making changes'; end if;
 if p_action='import_contacts' then
  if jsonb_typeof(p_input->'contacts')<>'array' or jsonb_array_length(p_input->'contacts') not between 1 and 50 then raise exception 'COMMUNICATIONS: Import between 1 and 50 contacts'; end if;
  for item in select value from jsonb_array_elements(p_input->'contacts') loop
   insert into public.sales_contacts(workspace_id,first_name,last_name,email,company,role,audience,relationship,status,stage,source,notes,outreach_approved)
    values(p_workspace,item->>'first_name',item->>'last_name',item->>'email',item->>'company',item->>'role',item->>'audience',item->>'relationship',item->>'status',item->>'stage',item->>'source',item->>'notes',(item->>'outreach_approved')::boolean) returning * into contact;
   records=records||jsonb_build_array(to_jsonb(contact)-'workspace_id');
  end loop;
  return jsonb_build_object('contacts',records,'created_count',jsonb_array_length(records));
 end if;
 if p_action='enroll' then
  if not coalesce((settings.cadence->>'active')::boolean,false) then raise exception 'COMMUNICATIONS: Review and activate the cadence first'; end if;
  if jsonb_typeof(p_input->'contact_ids')<>'array' or jsonb_array_length(p_input->'contact_ids') not between 1 and 200 then raise exception 'COMMUNICATIONS: Select between 1 and 200 contacts'; end if;
  select array_agg(value::uuid) into ids from jsonb_array_elements_text(p_input->'contact_ids');
  if cardinality(ids)<>(select count(distinct x) from unnest(ids) x) then raise exception 'COMMUNICATIONS: Select each contact once'; end if;
  foreach selected_contact_id in array ids loop
   select * into contact from public.sales_contacts where id=selected_contact_id and workspace_id=p_workspace for update;
   if not found or contact.status<>'active' or not contact.outreach_approved then raise exception 'COMMUNICATIONS: Each enrolled contact must be active and approved for relevant outreach'; end if;
   if exists(select 1 from public.sales_enrollments where sales_enrollments.contact_id=contact.id and status in ('active','paused')) then raise exception 'COMMUNICATIONS_CONFLICT: A selected contact already has a running cadence'; end if;
   snapshot=public.communications_snapshot(p_workspace,settings.cadence,nullif(p_input->>'introduction_template_id','')::uuid,contact.id);
   insert into public.sales_enrollments(workspace_id,contact_id,cadence_snapshot) values(p_workspace,contact.id,snapshot) returning * into enrollment;
   enrollment_ids=array_append(enrollment_ids,enrollment.id);records=records||jsonb_build_array(to_jsonb(enrollment)-'workspace_id');
  end loop;
  perform public.communications_action(p_workspace,'prepare',jsonb_build_object('enrollment_ids',to_jsonb(enrollment_ids)));
  return jsonb_build_object('enrollments',records);
 end if;
 if p_action='prepare' then
  if not coalesce((settings.cadence->>'active')::boolean,false) then return jsonb_build_object('prepared_count',0);end if;
  for enrollment in select * from public.sales_enrollments where workspace_id=p_workspace and status='active' and public.communication_next_due(id)<=now_at and (not(p_input ? 'enrollment_ids') or id in(select value::uuid from jsonb_array_elements_text(p_input->'enrollment_ids'))) order by created_at limit 200 for update skip locked loop
   select * into contact from public.sales_contacts where id=enrollment.contact_id and workspace_id=p_workspace for update;
   if contact.status<>'active' or not contact.outreach_approved then
    update public.sales_enrollments set status='stopped',stop_reason='Contact is no longer eligible for outreach' where id=enrollment.id;
    update public.sales_messages set status='cancelled' where enrollment_id=enrollment.id and status in ('draft','failed');continue;
   end if;
   position=0;previous_offset=0;previous_sent=enrollment.started_at;
   for step in select value from jsonb_array_elements(enrollment.cadence_snapshot->'steps') loop
    select * into message from public.sales_messages where enrollment_id=enrollment.id and step_id=step->>'id';
    if found then
     if message.status in ('sent','sent_manual') then previous_sent=message.sent_at;previous_offset=(step->>'day_offset')::integer;position=position+1;continue;end if;
     exit;
    end if;
    due=greatest(enrollment.started_at+make_interval(days=>(step->>'day_offset')::integer),previous_sent+make_interval(days=>(step->>'day_offset')::integer-previous_offset));
    if due>now_at then exit;end if;
    template=step->'template_snapshot';
    if template is null or template->>'body' is null then raise exception 'COMMUNICATIONS: This enrollment has no approved template snapshot'; end if;
    insert into public.sales_messages(workspace_id,contact_id,enrollment_id,recipient_email,recipient_name,recipient_company,recipient_relationship,recipient_audience,step_id,step_index,template_id,template_version,template_name,subject,body,resource_url,resource_label,attachment_id,due_at)
     values(p_workspace,contact.id,enrollment.id,contact.email,trim(contact.first_name||' '||contact.last_name),contact.company,coalesce(enrollment.cadence_snapshot->>'relationship',contact.relationship),coalesce(enrollment.cadence_snapshot->>'audience',contact.audience),step->>'id',position,(step->>'template_id')::uuid,(template->>'version')::integer,template->>'name',public.communications_render(template->>'subject',contact,settings),public.communications_render(template->>'body',contact,settings),coalesce(template->>'resource_url',''),coalesce(template->>'resource_label',''),nullif(template->>'attachment_id','')::uuid,due) on conflict(enrollment_id,step_id) do nothing;
    if found then prepared=prepared+1;end if;exit;
   end loop;
  end loop;
  return jsonb_build_object('prepared_count',prepared);
 end if;
 if p_action='log_sent' then
  select * into message from public.sales_messages where id=(p_input->>'message_id')::uuid and workspace_id=p_workspace for update;
  if not found then raise exception 'COMMUNICATIONS: Message not found';end if;
  if message.updated_at is distinct from (p_input->>'expected_updated_at')::timestamptz then raise exception 'COMMUNICATIONS_CONFLICT: This message changed; refresh before logging a send';end if;
  select * into contact from public.sales_contacts where id=message.contact_id for update;
  select * into enrollment from public.sales_enrollments where id=message.enrollment_id for update;
  if message.status<>'draft' or contact.status<>'active' or not contact.outreach_approved or enrollment.status<>'active' then raise exception 'COMMUNICATIONS: Only an eligible active cadence draft can be recorded as sent';end if;
  if contact.email<>message.recipient_email then raise exception 'COMMUNICATIONS: This draft has an old recipient email; stop the cadence and enroll the updated contact';end if;
  now_at=coalesce(nullif(p_input->>'sent_at','')::timestamptz,clock_timestamp());
  if now_at>clock_timestamp() or now_at<message.created_at then raise exception 'COMMUNICATIONS: Enter the actual send time after the draft was created and not in the future';end if;
  update public.sales_messages set status='sent_manual',sent_at=now_at,delivery_method='manual' where id=message.id returning * into message;
  if contact.stage='new' then update public.sales_contacts set stage='contacted' where id=contact.id;end if;
  if message.step_index=jsonb_array_length(enrollment.cadence_snapshot->'steps')-1 then update public.sales_enrollments set status='completed',stop_reason='All cadence messages recorded as sent' where id=enrollment.id;end if;
  return jsonb_build_object('message',to_jsonb(message)-'workspace_id');
 end if;
 if p_action='log_reply' then
  select * into message from public.sales_messages where id=(p_input->>'message_id')::uuid and workspace_id=p_workspace for update;
  if not found or message.status not in ('sent','sent_manual') then raise exception 'COMMUNICATIONS: Select an actual sent message before logging its reply';end if;
  insert into public.sales_replies(workspace_id,contact_id,message_id,classification,received_at,notes) values(p_workspace,message.contact_id,message.id,p_input->>'classification',coalesce(nullif(p_input->>'received_at','')::timestamptz,clock_timestamp()),coalesce(p_input->>'notes','')) returning * into reply;
  if reply.classification<>'out_of_office' then
   update public.sales_contacts set status=case when reply.classification='unsubscribe' then 'unsubscribed' when status='active' then 'replied' else status end,stage=case when reply.classification='qualified' and stage not in ('client','closed') then 'qualified' when reply.classification in ('human','positive') and stage in ('new','contacted') then 'engaged' else stage end where id=message.contact_id;
   update public.sales_enrollments set status='stopped',stop_reason='Human reply recorded; follow up personally' where contact_id=message.contact_id and status in ('active','paused');
   update public.sales_messages set status='cancelled' where contact_id=message.contact_id and status in ('draft','failed');
  end if;
  return jsonb_build_object('reply',to_jsonb(reply)-'workspace_id');
 end if;
 if p_action='enrollment_status' then
  select * into enrollment from public.sales_enrollments where id=(p_input->>'enrollment_id')::uuid and workspace_id=p_workspace for update;
  if not found then raise exception 'COMMUNICATIONS: Enrollment not found';end if;
  if enrollment.updated_at is distinct from (p_input->>'expected_updated_at')::timestamptz then raise exception 'COMMUNICATIONS_CONFLICT: This enrollment changed; refresh first';end if;
  status_value=p_input->>'status';
  if status_value not in ('active','paused','stopped') or enrollment.status not in ('active','paused') then raise exception 'COMMUNICATIONS: Completed or stopped enrollments cannot be restarted';end if;
  select * into contact from public.sales_contacts where id=enrollment.contact_id for update;
  if status_value='active' and (contact.status<>'active' or not contact.outreach_approved) then raise exception 'COMMUNICATIONS: This contact is not eligible for outreach';end if;
  update public.sales_enrollments set status=status_value,stop_reason=case when status_value='stopped' then 'Stopped by coordinator' else '' end where id=enrollment.id returning * into enrollment;
  if status_value='stopped' then update public.sales_messages set status='cancelled' where enrollment_id=enrollment.id and status in ('draft','failed');end if;
  return jsonb_build_object('enrollment',to_jsonb(enrollment)-'workspace_id');
 end if;
 raise exception 'COMMUNICATIONS: Unsupported action';
end $$;

create function public.communication_contact_status() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare settings public.communication_settings;
begin
 if new.status<>'active' or not new.outreach_approved then
  update public.sales_enrollments set status='stopped',stop_reason='Contact status or outreach permission changed' where contact_id=new.id and workspace_id=new.workspace_id and status in ('active','paused');
  update public.sales_messages set status='cancelled' where contact_id=new.id and workspace_id=new.workspace_id and status in ('draft','failed');
 elsif (tg_op='INSERT' or not old.outreach_approved) and not exists(select 1 from public.sales_enrollments where contact_id=new.id) then
  select * into settings from public.communication_settings where workspace_id=new.workspace_id;
  if coalesce((settings.cadence->>'active')::boolean,false) and coalesce((settings.cadence->>'auto_enroll')::boolean,false) then perform public.communications_action(new.workspace_id,'enroll',jsonb_build_object('contact_ids',jsonb_build_array(new.id)));end if;
 end if;
 return new;
end $$;
create trigger sales_contact_status after insert or update of status,outreach_approved on public.sales_contacts for each row execute function public.communication_contact_status();
revoke all on public.communication_settings,public.sales_contacts,public.sales_templates,public.sales_enrollments,public.sales_messages,public.sales_replies,public.property_knowledge,public.guest_response_drafts,public.communication_resources from public;
revoke execute on function public.communications_snapshot(uuid,jsonb,uuid,uuid),public.check_communications_record(),public.communications_render(text,public.sales_contacts,public.communication_settings),public.communication_next_due(uuid),public.communications_action(uuid,text,jsonb),public.communication_contact_status() from public;
