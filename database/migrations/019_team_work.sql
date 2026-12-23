-- Shared work remains scoped to the approved owner workspace. Inspectors gain no team access.
create table public.team_members (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 user_id uuid references public.auth_users on delete restrict,name text not null check(length(trim(name)) between 1 and 150),
 email text not null check(email=lower(trim(email)) and length(email) between 3 and 254),active boolean not null default true,
 version integer not null default 1 check(version>0),created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),unique(workspace_id,email)
);
create unique index team_member_active_email on public.team_members(email) where active;
create unique index team_member_active_user on public.team_members(user_id) where active and user_id is not null;
create table public.team_tasks (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 title text not null check(length(trim(title)) between 1 and 200),description text not null default '' check(length(description)<=6000),
 property_id uuid references public.properties on delete restrict,assigned_to text not null default 'unassigned' check(length(assigned_to)<=40),
 status text not null default 'pending' check(status in ('pending','working_on_it','stuck','no_resolution','done','cancelled_task')),
 due_date date,seed_key text check(seed_key is null or length(seed_key)<=100),
 version integer not null default 1 check(version>0),created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),unique(workspace_id,seed_key)
);
create index team_tasks_workspace_due on public.team_tasks(workspace_id,due_date,id);
create table public.team_plans (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null unique references public.workspaces on delete cascade,
 start_date date not null,end_date date not null check(end_date>start_date),version integer not null default 1 check(version>0),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp()
);
create table public.team_training_sessions (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,plan_id uuid not null references public.team_plans on delete restrict,
 sequence integer not null check(sequence between 1 and 100),title text not null check(length(trim(title)) between 1 and 200),scheduled_date date not null,
 objectives text not null default '' check(length(objectives)<=4000),evidence text not null default '' check(length(evidence)<=4000),
 status text not null default 'pending' check(status in ('pending','working_on_it','done')),version integer not null default 1 check(version>0),updated_at timestamptz not null default clock_timestamp(),unique(plan_id,sequence)
);
create table public.team_checkpoints (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,plan_id uuid not null references public.team_plans on delete restrict,
 week_number integer not null check(week_number between 1 and 20),title text not null check(length(trim(title)) between 1 and 200),scheduled_date date not null,
 focus text not null default '' check(length(focus)<=4000),evidence text not null default '' check(length(evidence)<=4000),coordinator_notes text not null default '' check(length(coordinator_notes)<=4000),
 score integer check(score between 1 and 5),assessment_notes text not null default '' check(length(assessment_notes)<=4000),next_actions text not null default '' check(length(next_actions)<=4000),
 result text not null default 'pending' check(result in ('pending','on_track','needs_support','complete')),assessed_at timestamptz,assessed_by uuid references public.auth_users on delete restrict,
 version integer not null default 1 check(version>0),updated_at timestamptz not null default clock_timestamp(),unique(plan_id,week_number),
 check((assessed_at is null)=(assessed_by is null)),check(result='pending' or (score is not null and length(trim(assessment_notes))>0 and assessed_at is not null))
);
create table public.team_task_images (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,task_id uuid not null references public.team_tasks on delete restrict,
 name text not null check(length(trim(name)) between 1 and 180),mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
 size integer not null check(size between 1 and 5242880),object_path text not null unique,
 status text not null default 'pending' check(status in ('pending','uploaded')),uploaded_by uuid not null references public.auth_users on delete restrict,
 created_at timestamptz not null default clock_timestamp(),uploaded_at timestamptz,
 check((status='uploaded')=(uploaded_at is not null))
);
create index team_task_images_parent on public.team_task_images(workspace_id,task_id);
create function public.check_team_record() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
 if tg_op='DELETE' then
  if tg_table_name<>'team_checkpoints' or old.assessed_at is not null or old.result<>'pending' or old.score is not null or length(trim(old.evidence||old.coordinator_notes||old.assessment_notes||old.next_actions))>0 then raise exception 'TEAM: A checkpoint with recorded evidence or an assessment cannot be deleted'; end if;
  return old;
 end if;
 if tg_op='UPDATE' and new.workspace_id<>old.workspace_id then raise exception 'TEAM: Records cannot move between workspaces'; end if;
 if tg_table_name='team_members' then
  if new.user_id is not null and not exists(select 1 from public.auth_users where id=new.user_id and lower(email)=new.email and "emailVerified"=true) then raise exception 'TEAM: Member identity does not match the approved account'; end if;
  if exists(select 1 from public.workspaces w join public.auth_users u on u.id=w.owner_id where w.id=new.workspace_id and lower(u.email)=new.email) then raise exception 'TEAM: The owner already has access'; end if;
 elsif tg_table_name='team_tasks' then
  if new.property_id is not null and not exists(select 1 from public.properties where id=new.property_id and workspace_id=new.workspace_id) then raise exception 'TEAM: Select a property in this workspace'; end if;
  if new.assigned_to not in ('owner','coordinator','unassigned') and not exists(select 1 from public.team_members where id::text=new.assigned_to and workspace_id=new.workspace_id and active) then raise exception 'TEAM: Select an active teammate'; end if;
 elsif tg_table_name in ('team_training_sessions','team_checkpoints') then
  if not exists(select 1 from public.team_plans where id=new.plan_id and workspace_id=new.workspace_id) then raise exception 'TEAM: Plan does not belong to this workspace'; end if;
  if tg_op='UPDATE' and new.plan_id<>old.plan_id then raise exception 'TEAM: Training records cannot move between plans'; end if;
  if tg_table_name='team_checkpoints' then
   if new.assessed_by is not null and not exists(select 1 from public.workspaces where id=new.workspace_id and owner_id=new.assessed_by) then raise exception 'TEAM: Only the owner can assess a checkpoint'; end if;
  end if;
 elsif tg_table_name='team_task_images' then
  if not exists(select 1 from public.team_tasks where id=new.task_id and workspace_id=new.workspace_id) then raise exception 'TEAM: Image task does not belong to this workspace'; end if;
  if new.object_path not like 'team/'||new.workspace_id::text||'/'||new.task_id::text||'/'||new.id::text||'/%' then raise exception 'TEAM: Invalid private image path'; end if;
  if tg_op='UPDATE' and (to_jsonb(new)-'status'-'uploaded_at') is distinct from (to_jsonb(old)-'status'-'uploaded_at') then raise exception 'TEAM: Uploaded image metadata is immutable'; end if;
 end if;
 if tg_op='UPDATE' and tg_table_name<>'team_task_images' then new.version=old.version+1;new.updated_at=clock_timestamp();end if;
 return new;
end $$;
create trigger team_member_scope before insert or update on public.team_members for each row execute function public.check_team_record();
create trigger team_task_scope before insert or update on public.team_tasks for each row execute function public.check_team_record();
create trigger team_plan_scope before insert or update on public.team_plans for each row execute function public.check_team_record();
create trigger team_training_scope before insert or update on public.team_training_sessions for each row execute function public.check_team_record();
create trigger team_checkpoint_scope before insert or update or delete on public.team_checkpoints for each row execute function public.check_team_record();
create trigger team_image_scope before insert or update on public.team_task_images for each row execute function public.check_team_record();
revoke all on public.team_members,public.team_tasks,public.team_plans,public.team_training_sessions,public.team_checkpoints,public.team_task_images from public;
revoke execute on function public.check_team_record() from public;

-- Coordinators may verify coverage; premium-increase acknowledgment stays owner-only in migration018.
create or replace function public.complete_insurance_review(p_workspace uuid,p_policy uuid,p_values jsonb,p_actor uuid,p_expected_updated_at timestamptz) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare policy public.property_insurance_policies; review public.insurance_policy_reviews; latest public.insurance_policy_reviews; reviewed date; current_day date=(clock_timestamp() at time zone 'America/New_York')::date; delta numeric; pct numeric; canonical jsonb;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace and owner_id=p_actor) and not exists(select 1 from public.team_members m join public.auth_users u on u.id=m.user_id where m.workspace_id=p_workspace and m.user_id=p_actor and m.active and lower(u.email)=m.email and u."emailVerified"=true) then raise exception 'INSURANCE: An approved active workspace coordinator or owner must complete this check'; end if;
 select * into policy from public.property_insurance_policies where workspace_id=p_workspace and id=p_policy for update;
 if not found then raise exception 'INSURANCE: Policy not found'; end if;
 if p_expected_updated_at is null or p_expected_updated_at is distinct from policy.updated_at then raise exception 'INSURANCE_CONFLICT: This policy changed. Reload before completing the check'; end if;
 if not policy.review_required and (policy.last_reviewed_on is null or current_day<(policy.last_reviewed_on+interval '1 year')::date) then raise exception 'INSURANCE_CONFLICT: This policy check is already complete. Edit and verify a new term or corrected details before another review'; end if;
 if p_values is null or jsonb_typeof(p_values)<>'object' or exists(select 1 from jsonb_object_keys(p_values) k where k not in ('reviewed_on','reviewed_by','coverage_verified','dates_verified','premium_verified','evidence_reference','notes')) then raise exception 'INSURANCE: Unsupported review field'; end if;
 if (p_values->'coverage_verified') is distinct from 'true'::jsonb or (p_values->'dates_verified') is distinct from 'true'::jsonb or (p_values->'premium_verified') is distinct from 'true'::jsonb then raise exception 'INSURANCE: Confirm active coverage, policy dates, and annual premium comparison'; end if;
 reviewed=(p_values->>'reviewed_on')::date;
 if reviewed is null or reviewed>current_day then raise exception 'INSURANCE: Enter an actual review date that is not in the future'; end if;
 if not policy.review_required and policy.last_reviewed_on is not null and current_day>=(policy.last_reviewed_on+interval '1 year')::date and reviewed<(policy.last_reviewed_on+interval '1 year')::date then raise exception 'INSURANCE: Use the actual annual check date on or after the annual review due date'; end if;
 if policy.status<>'active' or policy.cancellation_date is not null or policy.effective_date is null or policy.expiration_date is null or policy.renewal_date is null or policy.effective_date>current_day or policy.expiration_date<=current_day or reviewed<policy.effective_date or reviewed>=policy.expiration_date then raise exception 'INSURANCE: Verify current active coverage, resolve cancellation or nonrenewal notices, and confirm effective, expiration, and renewal dates before completing the check'; end if;
 if length(trim(policy.carrier))=0 or length(trim(policy.policy_number))=0 or length(trim(policy.evidence_reference))=0 or policy.previous_annual_premium is null or policy.annual_premium is null then raise exception 'INSURANCE: Confirm insurer, policy number, previous and current annual premiums, and policy evidence'; end if;
 if jsonb_typeof(p_values->'reviewed_by') is distinct from 'string' or length(trim(p_values->>'reviewed_by')) not between 1 and 150 or jsonb_typeof(p_values->'evidence_reference') is distinct from 'string' or length(trim(p_values->>'evidence_reference')) not between 1 and 2000 or length(coalesce(p_values->>'notes',''))>4000 then raise exception 'INSURANCE: Enter the reviewer and verification evidence'; end if;
 select * into latest from public.insurance_policy_reviews where workspace_id=p_workspace and policy_id=p_policy order by created_at desc,id desc limit 1;
 if found then
  if policy.effective_date<latest.effective_date then raise exception 'INSURANCE: A new review cannot move this policy back to an earlier term'; end if;
  if policy.effective_date>latest.effective_date or reviewed>=(latest.reviewed_on+interval '1 year')::date then policy.previous_annual_premium=latest.annual_premium;
  elsif policy.effective_date=latest.effective_date then policy.previous_annual_premium=latest.previous_annual_premium; end if;
  if reviewed<latest.reviewed_on then raise exception 'INSURANCE: A new review date cannot predate the last completed review'; end if;
 end if;
 delta=policy.annual_premium-policy.previous_annual_premium;pct=case when policy.previous_annual_premium=0 then null else round(delta/policy.previous_annual_premium*100,2) end;
 canonical=to_jsonb(policy)-array['id','workspace_id','created_at','updated_at','review_required','last_reviewed_on'];
 insert into public.insurance_policy_reviews(workspace_id,policy_id,property_id,reviewed_on,reviewed_by,effective_date,expiration_date,renewal_date,previous_annual_premium,annual_premium,increase_amount,increase_percent,evidence_reference,notes,snapshot)
 values(p_workspace,p_policy,policy.property_id,reviewed,trim(p_values->>'reviewed_by'),policy.effective_date,policy.expiration_date,policy.renewal_date,policy.previous_annual_premium,policy.annual_premium,delta,pct,trim(p_values->>'evidence_reference'),coalesce(p_values->>'notes',''),canonical) returning * into review;
 update public.property_insurance_policies set review_required=false,last_reviewed_on=reviewed,previous_annual_premium=policy.previous_annual_premium where id=p_policy returning * into policy;
 return jsonb_build_object('policy',to_jsonb(policy),'review',to_jsonb(review));
end $$;

