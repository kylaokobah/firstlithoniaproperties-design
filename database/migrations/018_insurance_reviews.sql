-- Verified annual insurance checks are independent of bill payment and tax/renewal completion.
create table public.property_insurance_policies (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,
 title text not null check(length(trim(title)) between 1 and 200),carrier text not null default '' check(length(carrier)<=200),policy_number text not null default '' check(length(policy_number)<=150),
 status text not null default 'unknown' check(status in ('unknown','active','pending_renewal','canceled','nonrenewed','lapsed','replaced')),
 effective_date date,expiration_date date,renewal_date date,cancellation_date date,
 previous_annual_premium numeric(14,2) check(previous_annual_premium is null or previous_annual_premium between 0 and 1000000000),
 annual_premium numeric(14,2) check(annual_premium is null or annual_premium between 0 and 1000000000),
 assignee text not null default '' check(length(assignee)<=150),evidence_reference text not null default '' check(length(evidence_reference)<=2000),document_url text not null default '' check(length(document_url)<=2000 and (document_url='' or document_url~'^https://[^[:space:]/?#@]+([/?#]|$)' and document_url!~'^https://[^/]*@')),
 notes text not null default '' check(length(notes)<=4000),review_required boolean not null default true,last_reviewed_on date,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 check(effective_date is null or expiration_date is null or expiration_date>effective_date),
 check(expiration_date is null or renewal_date is null or renewal_date>=expiration_date),
 check(effective_date is null or cancellation_date is null or cancellation_date>=effective_date)
);
create index property_insurance_workspace on public.property_insurance_policies(workspace_id,property_id,renewal_date);
create table public.insurance_policy_reviews (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 policy_id uuid not null references public.property_insurance_policies on delete restrict,property_id uuid not null references public.properties on delete restrict,
 reviewed_on date not null,reviewed_by text not null check(length(trim(reviewed_by)) between 1 and 150),
 effective_date date not null,expiration_date date not null,renewal_date date not null,
 previous_annual_premium numeric(14,2) not null check(previous_annual_premium between 0 and 1000000000),
 annual_premium numeric(14,2) not null check(annual_premium between 0 and 1000000000),
 increase_amount numeric(14,2) not null,increase_percent numeric(18,2),
 evidence_reference text not null check(length(trim(evidence_reference)) between 1 and 2000),notes text not null default '' check(length(notes)<=4000),snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 owner_acknowledged_at timestamptz,owner_acknowledged_by uuid references public.auth_users on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 check(expiration_date>effective_date and renewal_date>=expiration_date),
 check(increase_amount=annual_premium-previous_annual_premium),
 check((previous_annual_premium=0 and increase_percent is null) or (previous_annual_premium>0 and increase_percent=round((annual_premium-previous_annual_premium)/previous_annual_premium*100,2))),
 check((owner_acknowledged_at is null)=(owner_acknowledged_by is null)),
 check(owner_acknowledged_at is null or increase_amount>0)
);
create index insurance_reviews_workspace on public.insurance_policy_reviews(workspace_id,property_id,policy_id,created_at);
create function public.check_insurance_scope() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
 if tg_op='DELETE' then raise exception 'INSURANCE: Insurance history cannot be deleted'; end if;
 if not exists(select 1 from public.properties where id=new.property_id and workspace_id=new.workspace_id) then raise exception 'INSURANCE: Select a property in this workspace'; end if;
 if tg_table_name='insurance_policy_reviews' then
  if not exists(select 1 from public.property_insurance_policies where id=new.policy_id and property_id=new.property_id and workspace_id=new.workspace_id) then raise exception 'INSURANCE: Select a policy in this property workspace'; end if;
  if tg_op='UPDATE' then
   if (to_jsonb(new)-'owner_acknowledged_at'-'owner_acknowledged_by') is distinct from (to_jsonb(old)-'owner_acknowledged_at'-'owner_acknowledged_by') then raise exception 'INSURANCE: Completed review snapshots are immutable'; end if;
   if old.owner_acknowledged_at is not null or new.owner_acknowledged_at is null or not exists(select 1 from public.workspaces where id=new.workspace_id and owner_id=new.owner_acknowledged_by) then raise exception 'INSURANCE: Only the workspace owner may acknowledge a recorded increase once'; end if;
  end if;
 elsif tg_op='UPDATE' then
  if new.workspace_id<>old.workspace_id or new.property_id<>old.property_id then raise exception 'INSURANCE: Policies cannot be moved between properties or workspaces'; end if;
  new.updated_at=clock_timestamp();
 end if;
 return new;
end $$;
create trigger insurance_policy_scope before insert or update or delete on public.property_insurance_policies for each row execute function public.check_insurance_scope();
create trigger insurance_review_scope before insert or update or delete on public.insurance_policy_reviews for each row execute function public.check_insurance_scope();

create function public.save_insurance_policy(p_workspace uuid,p_id uuid,p_values jsonb,p_expected_updated_at timestamptz default null) returns public.property_insurance_policies language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare current_record public.property_insurance_policies; values_record public.property_insurance_policies; result public.property_insurance_policies; latest public.insurance_policy_reviews; key text; value numeric;
begin
 if p_values is null or jsonb_typeof(p_values)<>'object' then raise exception 'INSURANCE: Enter a policy object'; end if;
 if exists(select 1 from jsonb_object_keys(p_values) k where k not in ('property_id','title','carrier','policy_number','status','effective_date','expiration_date','renewal_date','cancellation_date','previous_annual_premium','annual_premium','assignee','evidence_reference','document_url','notes')) then raise exception 'INSURANCE: Unsupported policy field'; end if;
 foreach key in array array['previous_annual_premium','annual_premium'] loop
  if p_values?key and p_values->key<>'null'::jsonb then
   if jsonb_typeof(p_values->key)<>'number' then raise exception 'INSURANCE: Premiums must be annual numeric amounts, not text'; end if;
   value=(p_values->>key)::numeric;
   if value<0 or value>1000000000 or value<>trunc(value,2) then raise exception 'INSURANCE: Use non-negative annual premiums with at most two decimal places'; end if;
  end if;
 end loop;
 values_record=jsonb_populate_record(null::public.property_insurance_policies,p_values);
 if not exists(select 1 from public.properties where id=values_record.property_id and workspace_id=p_workspace) then raise exception 'INSURANCE: Select a property in this workspace'; end if;
 perform pg_advisory_xact_lock(hashtextextended(values_record.property_id::text||':insurance',0));
 if p_id is not null then
  select * into current_record from public.property_insurance_policies where workspace_id=p_workspace and id=p_id for update;
  if not found then raise exception 'INSURANCE: Policy not found'; end if;
  if p_expected_updated_at is null or p_expected_updated_at is distinct from current_record.updated_at then raise exception 'INSURANCE_CONFLICT: This policy changed. Reload before saving'; end if;
  if values_record.property_id<>current_record.property_id then raise exception 'INSURANCE: Policy cannot be moved to another property'; end if;
 else
  if p_expected_updated_at is not null then raise exception 'INSURANCE: New policies do not have a previous update version'; end if;
 end if;
 if values_record.status='replaced' and not exists(select 1 from public.property_insurance_policies where workspace_id=p_workspace and property_id=values_record.property_id and id is distinct from p_id and status='active' and review_required=false and effective_date<=(clock_timestamp() at time zone 'America/New_York')::date and expiration_date>(clock_timestamp() at time zone 'America/New_York')::date) then raise exception 'INSURANCE: Record and complete the check for an active replacement policy before resolving this old policy as replaced'; end if;
 if p_id is not null then
  select * into latest from public.insurance_policy_reviews where workspace_id=p_workspace and policy_id=p_id order by created_at desc,id desc limit 1;
  if found and values_record.effective_date is not null then
   if values_record.effective_date>latest.effective_date or (clock_timestamp() at time zone 'America/New_York')::date>=(latest.reviewed_on+interval '1 year')::date then values_record.previous_annual_premium=latest.annual_premium;
   elsif values_record.effective_date=latest.effective_date then values_record.previous_annual_premium=latest.previous_annual_premium;
   end if;
  end if;
 end if;
 if p_id is null then
  insert into public.property_insurance_policies(workspace_id,property_id,title,carrier,policy_number,status,effective_date,expiration_date,renewal_date,cancellation_date,previous_annual_premium,annual_premium,assignee,evidence_reference,document_url,notes)
  values(p_workspace,values_record.property_id,values_record.title,coalesce(values_record.carrier,''),coalesce(values_record.policy_number,''),coalesce(values_record.status,'unknown'),values_record.effective_date,values_record.expiration_date,values_record.renewal_date,values_record.cancellation_date,values_record.previous_annual_premium,values_record.annual_premium,coalesce(values_record.assignee,''),coalesce(values_record.evidence_reference,''),coalesce(values_record.document_url,''),coalesce(values_record.notes,'')) returning * into result;
 else
  update public.property_insurance_policies set title=values_record.title,carrier=coalesce(values_record.carrier,''),policy_number=coalesce(values_record.policy_number,''),status=values_record.status,effective_date=values_record.effective_date,expiration_date=values_record.expiration_date,renewal_date=values_record.renewal_date,cancellation_date=values_record.cancellation_date,previous_annual_premium=values_record.previous_annual_premium,annual_premium=values_record.annual_premium,assignee=coalesce(values_record.assignee,''),evidence_reference=coalesce(values_record.evidence_reference,''),document_url=coalesce(values_record.document_url,''),notes=coalesce(values_record.notes,''),
   review_required=current_record.review_required or (to_jsonb(values_record)-array['id','workspace_id','created_at','updated_at','review_required','last_reviewed_on','notes','assignee']) is distinct from (to_jsonb(current_record)-array['id','workspace_id','created_at','updated_at','review_required','last_reviewed_on','notes','assignee'])
  where id=p_id returning * into result;
 end if;
 return result;
end $$;

create function public.complete_insurance_review(p_workspace uuid,p_policy uuid,p_values jsonb,p_actor uuid,p_expected_updated_at timestamptz) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare policy public.property_insurance_policies; review public.insurance_policy_reviews; latest public.insurance_policy_reviews; reviewed date; current_day date=(clock_timestamp() at time zone 'America/New_York')::date; delta numeric; pct numeric; canonical jsonb;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace and owner_id=p_actor) then raise exception 'INSURANCE: The authenticated workspace owner must complete this check'; end if;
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

create function public.acknowledge_insurance_increase(p_workspace uuid,p_review uuid,p_actor uuid) returns public.insurance_policy_reviews language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare review public.insurance_policy_reviews;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace and owner_id=p_actor) then raise exception 'INSURANCE: Only the authenticated workspace owner may acknowledge a premium increase'; end if;
 select * into review from public.insurance_policy_reviews where workspace_id=p_workspace and id=p_review for update;
 if not found then raise exception 'INSURANCE: Review not found'; end if;
 if review.increase_amount<=0 then raise exception 'INSURANCE: This review has no premium increase to acknowledge'; end if;
 if review.owner_acknowledged_at is not null then return review; end if;
 update public.insurance_policy_reviews set owner_acknowledged_at=clock_timestamp(),owner_acknowledged_by=p_actor where id=p_review returning * into review;
 return review;
end $$;
revoke all on public.property_insurance_policies,public.insurance_policy_reviews from public;
revoke all on function public.save_insurance_policy(uuid,uuid,jsonb,timestamptz),public.complete_insurance_review(uuid,uuid,jsonb,uuid,timestamptz),public.acknowledge_insurance_increase(uuid,uuid,uuid) from public;
