-- Monthly cash reporting is an owner-maintained ledger, separate from reservations and invoice history.
create table public.monthly_cash_reports (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,month date not null check(extract(day from month)=1),
 version integer not null check(version>=1),payload jsonb not null check(jsonb_typeof(payload)='object'),snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),unique(workspace_id,property_id,month)
);
create table public.monthly_cash_report_versions (
 report_id uuid not null references public.monthly_cash_reports on delete restrict,workspace_id uuid not null references public.workspaces on delete cascade,
 version integer not null check(version>=1),snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),created_at timestamptz not null default clock_timestamp(),primary key(report_id,version)
);
create index monthly_cash_reports_workspace on public.monthly_cash_reports(workspace_id,property_id,month);
create index monthly_cash_versions_workspace on public.monthly_cash_report_versions(workspace_id,report_id,version);

create function public.validate_monthly_cash_payload(p_payload jsonb,p_month date) returns void language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare key text; item jsonb; amount numeric; seen text[]='{}';income_seen text[]='{}';source_key text;cutoff date;entry_date date;income_cash numeric=0;income_earned numeric=0;income_allocated boolean=true;expected_income jsonb;expected_cash jsonb;
begin
 if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'MONTHLY_CASH: Enter a valid monthly report';end if;
 if (select count(*) from jsonb_object_keys(p_payload))<>24 or exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('as_of_date','prepared_by','income_earned','cash_collected','income_entries','opening_cash','owner_contributions','owner_distributions','reserve_opening','reserve_target','reserve_funded','reserve_withdrawn','minimum_cash_buffer','reported_closing_cash','expenses','income_complete','costs_complete','obligations_complete','reserves_complete','bank_reconciled','income_notes','reserve_notes','owner_cash_notes','notes')) then raise exception 'MONTHLY_CASH: The report contains unsupported or missing fields';end if;
 foreach key in array array['income_earned','cash_collected','opening_cash','owner_contributions','owner_distributions','reserve_opening','reserve_target','reserve_funded','reserve_withdrawn','minimum_cash_buffer','reported_closing_cash'] loop
  if not(p_payload ? key) or jsonb_typeof(p_payload->key) not in ('number','null') then raise exception 'MONTHLY_CASH: Enter amounts or leave unknown values blank';end if;
  if jsonb_typeof(p_payload->key)='number' then
   amount=(p_payload->>key)::numeric;
   if abs(amount)>1000000000 or round(amount,2)<>amount or (key not in ('income_earned','cash_collected','opening_cash','reported_closing_cash') and amount<0) then raise exception 'MONTHLY_CASH: Enter valid amounts with at most two decimal places';end if;
  end if;
 end loop;
 foreach key in array array['income_complete','costs_complete','obligations_complete','reserves_complete','bank_reconciled'] loop
  if jsonb_typeof(p_payload->key) is distinct from 'boolean' then raise exception 'MONTHLY_CASH: Confirm valid review checks';end if;
 end loop;
 foreach key in array array['as_of_date','prepared_by','income_notes','reserve_notes','owner_cash_notes','notes'] loop
  if jsonb_typeof(p_payload->key) is distinct from 'string' then raise exception 'MONTHLY_CASH: Enter valid report notes';end if;
 end loop;
 if length(p_payload->>'prepared_by')>160 or length(p_payload->>'income_notes')>4000 or length(p_payload->>'reserve_notes')>4000 or length(p_payload->>'owner_cash_notes')>4000 or length(p_payload->>'notes')>8000 then raise exception 'MONTHLY_CASH: Shorten the report notes';end if;
 if (p_payload->>'as_of_date')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'MONTHLY_CASH: Select a valid report date';end if;
 cutoff=(p_payload->>'as_of_date')::date;
 if cutoff<p_month or cutoff>=(p_month+interval '1 month')::date or cutoff>(clock_timestamp() at time zone 'America/New_York')::date then raise exception 'MONTHLY_CASH: The report date must be in the selected month and cannot be in the future';end if;
 if jsonb_typeof(p_payload->'income_entries') is distinct from 'array' or jsonb_array_length(p_payload->'income_entries')>200 then raise exception 'MONTHLY_CASH: Use up to 200 income entries per report';end if;
 for item in select value from jsonb_array_elements(p_payload->'income_entries') loop
  if jsonb_typeof(item)<>'object' or (select count(*) from jsonb_object_keys(item))<>9 or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','kind','date','amount','earned_amount','channel','reference','counterparty','notes')) then raise exception 'MONTHLY_CASH: Enter valid individual income entries';end if;
  if item->>'id' is null or (item->>'id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or item->>'id'=any(income_seen) then raise exception 'MONTHLY_CASH: Each income entry needs a unique identity';end if;
  income_seen=array_append(income_seen,item->>'id');
  if jsonb_typeof(item->'kind')<>'string' or item->>'kind' not in ('payment','refund','earned') or jsonb_typeof(item->'channel')<>'string' or item->>'channel' not in ('airbnb','vrbo','direct','other') then raise exception 'MONTHLY_CASH: Choose a valid income kind and payment channel';end if;
  if jsonb_typeof(item->'date')<>'string' or (item->>'date')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'MONTHLY_CASH: Select a valid income entry date';end if;
  entry_date=(item->>'date')::date;if entry_date<p_month or entry_date>cutoff then raise exception 'MONTHLY_CASH: Income entry dates must be in this month and on or before the report date';end if;
  foreach key in array array['reference','counterparty','notes'] loop if jsonb_typeof(item->key)<>'string' then raise exception 'MONTHLY_CASH: Enter valid income references and notes';end if;end loop;
  if length(item->>'reference')>200 or length(item->>'counterparty')>200 or length(item->>'notes')>1000 then raise exception 'MONTHLY_CASH: Shorten income references and notes';end if;
  if jsonb_typeof(item->'amount')<>'number' then raise exception 'MONTHLY_CASH: Enter an income entry amount';end if;
  amount=(item->>'amount')::numeric;if abs(amount)>1000000000 or amount=0 or round(amount,2)<>amount or (item->>'kind'<>'earned' and amount<0) then raise exception 'MONTHLY_CASH: Enter positive payment/refund amounts or non-zero signed earned-only amounts';end if;
  if item->>'kind'='earned' then
   if jsonb_typeof(item->'earned_amount')<>'null' then raise exception 'MONTHLY_CASH: Earned-only entries use the signed amount, not a separate allocation';end if;
   income_earned=income_earned+amount;
  else
   income_cash=income_cash+case when item->>'kind'='refund' then -amount else amount end;
   if jsonb_typeof(item->'earned_amount')='null' then income_allocated=false;
   elsif jsonb_typeof(item->'earned_amount')='number' then
    if (item->>'earned_amount')::numeric<0 or (item->>'earned_amount')::numeric>amount or round((item->>'earned_amount')::numeric,2)<>(item->>'earned_amount')::numeric then raise exception 'MONTHLY_CASH: The earned allocation must be between zero and the entry amount';end if;
    income_earned=income_earned+case when item->>'kind'='refund' then -(item->>'earned_amount')::numeric else (item->>'earned_amount')::numeric end;
   else raise exception 'MONTHLY_CASH: Enter an earned allocation or leave it unknown';end if;
  end if;
 end loop;
 expected_cash=to_jsonb(income_cash);expected_income=case when income_allocated then to_jsonb(income_earned) else 'null'::jsonb end;
 if jsonb_array_length(p_payload->'income_entries')=0 and not(p_payload->>'income_complete')::boolean then expected_cash='null'::jsonb;expected_income='null'::jsonb;end if;
 if p_payload->'cash_collected' is distinct from expected_cash or p_payload->'income_earned' is distinct from expected_income then raise exception 'MONTHLY_CASH: Income totals must match individual payment, refund and earned-income entries';end if;
 if jsonb_typeof(p_payload->'expenses') is distinct from 'array' or jsonb_array_length(p_payload->'expenses')>100 then raise exception 'MONTHLY_CASH: Use up to 100 cash cost lines per report';end if;
 for item in select value from jsonb_array_elements(p_payload->'expenses') loop
  if jsonb_typeof(item)<>'object' or (select count(*) from jsonb_object_keys(item))<>11 or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','group','label','category','amount_due','cash_paid','unpaid_due','source_type','source_id','source_reference','notes')) then raise exception 'MONTHLY_CASH: Enter valid cash cost lines';end if;
  if item->>'id' is null or (item->>'id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or item->>'id'=any(seen) then raise exception 'MONTHLY_CASH: Each cash cost line needs a unique identity';end if;
  seen=array_append(seen,item->>'id');
  if jsonb_typeof(item->'group')<>'string' or item->>'group' not in ('operating','obligation') or jsonb_typeof(item->'source_type')<>'string' or item->>'source_type' not in ('manual','utility_invoice','property_service','property_obligation') then raise exception 'MONTHLY_CASH: Choose valid cash cost categories';end if;
  if jsonb_typeof(item->'label')<>'string' or length(trim(item->>'label')) not between 1 and 200 or jsonb_typeof(item->'category')<>'string' or length(item->>'category')>80 or jsonb_typeof(item->'notes')<>'string' or length(item->>'notes')>2000 or jsonb_typeof(item->'source_reference')<>'string' or length(item->>'source_reference')>1500 then raise exception 'MONTHLY_CASH: Enter valid cash cost labels and notes';end if;
  foreach key in array array['amount_due','cash_paid','unpaid_due'] loop
   if jsonb_typeof(item->key) not in ('number','null') then raise exception 'MONTHLY_CASH: Enter valid cost amounts';end if;
   if jsonb_typeof(item->key)='number' then amount=(item->>key)::numeric;if amount<0 or amount>1000000000 or round(amount,2)<>amount then raise exception 'MONTHLY_CASH: Cost amounts must be non-negative with at most two decimal places';end if;end if;
  end loop;
  if (item->>'unpaid_due')::numeric>(item->>'amount_due')::numeric then raise exception 'MONTHLY_CASH: An unpaid balance cannot exceed the line amount due';end if;
  if item->>'source_type'='manual' and jsonb_typeof(item->'source_id')<>'null' then raise exception 'MONTHLY_CASH: Manual lines cannot claim source identities';end if;
  if item->>'source_type'<>'manual' then
   if jsonb_typeof(item->'source_id')<>'string' or (item->>'source_id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'MONTHLY_CASH: Select valid source records';end if;
   source_key=(item->>'source_type')||':'||(item->>'source_id');if source_key=any(seen) then raise exception 'MONTHLY_CASH: Do not count the same source cost twice';end if;seen=array_append(seen,source_key);
  end if;
 end loop;
 if (p_payload->>'reserve_opening')::numeric+(p_payload->>'reserve_funded')::numeric<(p_payload->>'reserve_withdrawn')::numeric then raise exception 'MONTHLY_CASH: Reserve withdrawals exceed the recorded reserve balance and funding';end if;
end $$;

create function public.save_monthly_cash_report(p_workspace uuid,p_property uuid,p_month date,p_payload jsonb,p_expected_updated_at timestamptz) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare property public.properties; existing public.monthly_cash_reports; saved public.monthly_cash_reports;report_snapshot jsonb;clean jsonb;lines jsonb='[]'::jsonb;item jsonb;reference text;report_id uuid;revision integer;stamp timestamptz=clock_timestamp();today date=(clock_timestamp() at time zone 'America/New_York')::date;
begin
 if p_month is null or extract(day from p_month)<>1 or p_month<date '1900-01-01' or p_month>date_trunc('month',today)::date then raise exception 'MONTHLY_CASH: Choose a report month that has started';end if;
 select * into property from public.properties where id=p_property and workspace_id=p_workspace for share;
 if not found then raise exception 'MONTHLY_CASH: Select a property in this workspace';end if;
 perform public.validate_monthly_cash_payload(p_payload,p_month);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace::text||p_property::text||p_month::text,18353));
 select * into existing from public.monthly_cash_reports where workspace_id=p_workspace and property_id=p_property and month=p_month for update;
 if found then
  if p_expected_updated_at is null or existing.updated_at is distinct from p_expected_updated_at then raise exception 'MONTHLY_CASH_CONFLICT: The report changed; refresh before saving';end if;
  report_id=existing.id;revision=existing.version+1;
 else
  if p_expected_updated_at is not null then raise exception 'MONTHLY_CASH_CONFLICT: The original report could not be found; refresh';end if;
  report_id=gen_random_uuid();revision=1;
 end if;
 stamp=greatest(clock_timestamp(),coalesce(existing.updated_at+interval '1 microsecond',clock_timestamp()));
 for item in select value from jsonb_array_elements(p_payload->'expenses') loop
  reference='';
  if item->>'source_type'='utility_invoice' then
   select left(a.provider||' / '||a.name||'; invoice month '||i.billing_month::text||'; recorded amount '||coalesce(i.amount::text,'unknown')||'; payment status '||i.payment_status||'; paid date '||coalesce(i.paid_date::text,'not confirmed')||'; source updated '||i.updated_at::text,1500) into reference from public.utility_invoices i join public.utility_accounts a on a.id=i.account_id where i.id=(item->>'source_id')::uuid and i.workspace_id=p_workspace and i.property_id=p_property;
   if not found then raise exception 'MONTHLY_CASH: Invoice source does not belong to this property';end if;
  elsif item->>'source_type'='property_service' then
   select left(title||'; service status '||status||'; recorded cost '||coalesce(cost::text,'unknown')||'; completion is not payment confirmation',1500) into reference from public.property_services where id=(item->>'source_id')::uuid and workspace_id=p_workspace and property_id=p_property;
   if not found then raise exception 'MONTHLY_CASH: Service source does not belong to this property';end if;
  elsif item->>'source_type'='property_obligation' then
   select left(title||'; deadline '||due_date::text||'; recorded amount '||coalesce(amount::text,'unknown')||'; obligation status '||status||'; completion does not establish this month cash paid',1500) into reference from public.property_obligations where id=(item->>'source_id')::uuid and workspace_id=p_workspace and property_id=p_property;
   if not found then raise exception 'MONTHLY_CASH: Obligation source does not belong to this property';end if;
  end if;
  lines=lines||jsonb_build_array(jsonb_set(item,'{source_reference}',to_jsonb(reference)));
 end loop;
 clean=jsonb_set(p_payload,'{expenses}',lines);
 report_snapshot=jsonb_build_object('report_id',report_id,'property',jsonb_build_object('id',property.id,'name',property.name,'location',property.location,'rental_type',property.rental_type,'county',property.county,'state',property.state),'month',p_month,'version',revision,'payload',clean,'assessment_date',today,'saved_at',stamp);
 if existing.id is null then
  insert into public.monthly_cash_reports(id,workspace_id,property_id,month,version,payload,snapshot,created_at,updated_at) values(report_id,p_workspace,p_property,p_month,revision,clean,report_snapshot,stamp,stamp) returning * into saved;
 else
  update public.monthly_cash_reports set version=revision,payload=clean,snapshot=report_snapshot,updated_at=stamp where id=report_id returning * into saved;
 end if;
 insert into public.monthly_cash_report_versions(report_id,workspace_id,version,snapshot,created_at) values(report_id,p_workspace,revision,report_snapshot,stamp);
 return to_jsonb(saved)-'workspace_id';
end $$;
create function public.prevent_monthly_cash_version_update() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$begin raise exception 'MONTHLY_CASH: Saved report revisions cannot be rewritten; save a new revision';end $$;
create trigger monthly_cash_version_immutable before update on public.monthly_cash_report_versions for each row execute function public.prevent_monthly_cash_version_update();
revoke all on public.monthly_cash_reports,public.monthly_cash_report_versions from public;
revoke execute on function public.validate_monthly_cash_payload(jsonb,date),public.save_monthly_cash_report(uuid,uuid,date,jsonb,timestamptz),public.prevent_monthly_cash_version_update() from public;
