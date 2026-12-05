-- Apply with the migration administrator after creating the non-administrative cohost_runtime role.
-- The role must not own these objects, inherit the administrator, or have BYPASSRLS/CREATEROLE.
grant usage on schema public to cohost_runtime;
grant select on public.workspaces,public.properties,public.units,public.contacts,public.feeds,
 public.reservations,public.property_services,public.property_obligations,public.laundry_loads,
 public.cleaning_visits,public.inspector_members,public.property_inspections,
 public.inspection_files,public.inspection_submissions to cohost_runtime;
grant insert on public.contacts,public.property_services,public.property_obligations,
 public.laundry_loads,public.cleaning_visits,public.inspector_members,
 public.property_inspections to cohost_runtime;
-- Pending evidence must be reserved through the row-locked quota check.
revoke insert on public.inspection_files from cohost_runtime;
grant update on public.contacts,public.feeds,public.reservations,
 public.property_services,public.property_obligations,public.laundry_loads,
 public.cleaning_visits,public.inspector_members,public.property_inspections to cohost_runtime;
-- Room changes acquire the property lock before touching room rows.
revoke update on public.units from cohost_runtime;
grant delete on public.inspection_files to cohost_runtime;
grant insert on public.calendar_sync_runs to cohost_runtime;
grant select(execution_id) on public.calendar_sync_runs to cohost_runtime;
grant execute on function public.bootstrap_owner_workspace(uuid),
 public.seed_owner_reference(uuid,jsonb,jsonb),
 public.create_reservation(uuid,uuid,uuid,text,date,date,text,text),
 public.acquire_feed_sync(uuid,uuid,text),public.apply_feed_snapshot(uuid,jsonb,uuid),
 public.fail_feed_sync(uuid,uuid,text),public.configure_property(uuid,uuid,jsonb),
 public.save_property_rooms(uuid,uuid,jsonb,jsonb),public.rename_property_room(uuid,uuid,text),
 public.create_calendar_feed(uuid,uuid,uuid,text,text,text),
 public.archive_calendar_feed(uuid,uuid,boolean),
 public.save_portfolio_property(uuid,uuid,jsonb),
 public.complete_property_obligation(uuid,uuid,date,boolean,date),
 public.bind_inspector(uuid,text),public.save_inspection_checklist(uuid,uuid,jsonb,text),
 public.submit_inspection(uuid,uuid,jsonb,text),
 public.review_inspection(uuid,uuid,text,text),
 public.finalize_inspection_file(uuid,uuid),
 public.reserve_inspection_file(uuid,uuid,uuid,text,text,integer) to cohost_runtime;
-- Better Auth has its own session checks and stores no credentials in browser JavaScript.
grant select,insert,update,delete on public.auth_users,public.auth_sessions,
 public.auth_accounts,public.auth_verifications,public.auth_rate_limits to cohost_runtime;
