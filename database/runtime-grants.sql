-- Apply with the migration administrator after creating the non-administrative cohost_runtime role.
-- Shared tasks, onboarding and approved coordinator identities are server-authorized per workspace.
grant select,insert,update on public.team_members,public.team_tasks,public.team_plans,
 public.team_training_sessions,public.team_checkpoints,public.team_task_images to cohost_runtime;
-- Rescheduling may remove only empty, unassessed surplus checkpoints; the trigger protects recorded evidence.
grant delete on public.team_checkpoints to cohost_runtime;
-- The role must not own these objects, inherit the administrator, or have BYPASSRLS/CREATEROLE.
grant usage on schema public to cohost_runtime;
-- Insurance review snapshots and owner acknowledgments are changed only by scoped transactional functions.
grant select on public.property_insurance_policies,public.insurance_policy_reviews to cohost_runtime;
grant execute on function public.save_insurance_policy(uuid,uuid,jsonb,timestamptz),
 public.complete_insurance_review(uuid,uuid,jsonb,uuid,timestamptz),
 public.acknowledge_insurance_increase(uuid,uuid,uuid) to cohost_runtime;
grant select on public.monthly_cash_reports,public.monthly_cash_report_versions to cohost_runtime;
grant execute on function public.save_monthly_cash_report(uuid,uuid,date,jsonb,timestamptz) to cohost_runtime;
-- Communication delivery state, enrollment snapshots and attribution are written only by the transactional action.
grant select on public.communication_settings,public.sales_contacts,public.sales_templates,
 public.sales_enrollments,public.sales_messages,public.sales_replies,public.property_knowledge,
 public.guest_response_drafts,public.communication_resources to cohost_runtime;
grant update(company_name,sender_name,sender_email,phone,website,postal_address,brand_tone,signature,
 company_facts,guest_rules,cadence,reply_target,positive_target,opportunity_target)
 on public.communication_settings to cohost_runtime;
grant insert(workspace_id,first_name,last_name,email,company,role,audience,relationship,status,stage,source,notes,outreach_approved),
 update(first_name,last_name,email,company,role,audience,relationship,status,stage,source,notes,outreach_approved)
 on public.sales_contacts to cohost_runtime;
grant insert(workspace_id,name,audience,kind,subject,body,resource_url,resource_label,attachment_id,active,approved),
 update(name,audience,kind,subject,body,resource_url,resource_label,attachment_id,active,approved)
 on public.sales_templates to cohost_runtime;
grant update(subject,body) on public.sales_messages to cohost_runtime;
grant insert(workspace_id,property_id,facts,policies,escalation,confirmed),update(facts,policies,escalation,confirmed)
 on public.property_knowledge to cohost_runtime;
grant insert(workspace_id,property_id,audience,purpose,reply_length,issue,incoming_message,context,subject,body,verification_notes,missing_facts,recommended_action,model),
 update(subject,body) on public.guest_response_drafts to cohost_runtime;
grant insert(id,workspace_id,filename,content_type,size_bytes,blob_pathname,active,status),
 update(status,uploaded_at,active) on public.communication_resources to cohost_runtime;
grant execute on function public.communications_action(uuid,text,jsonb),public.claim_communication_generation(uuid) to cohost_runtime;
grant select on public.annual_cost_plans,public.unassigned_cost_entries to cohost_runtime;
grant insert(workspace_id,property_id,year,title,category,provider,amount_per_occurrence,occurrences_per_year,cost_basis,funding_method,notes,active),
 update(title,category,provider,amount_per_occurrence,occurrences_per_year,cost_basis,funding_method,notes,active) on public.annual_cost_plans to cohost_runtime;
grant insert(billing_frequency,invoice_month),update(billing_frequency,invoice_month) on public.utility_accounts to cohost_runtime;
grant execute on function public.assign_operating_cost_entries(uuid,uuid,jsonb,jsonb) to cohost_runtime;
grant select on public.listing_links to cohost_runtime;
grant insert(workspace_id,property_id,unit_id,platform,url,label,active),update(url,label,active)
 on public.listing_links to cohost_runtime;
grant select on public.utility_preferences to cohost_runtime;
grant insert(workspace_id,email_recipients),update(email_recipients) on public.utility_preferences to cohost_runtime;
-- Source labels/cell provenance are administrator-only imports. Runtime edits cannot rewrite them.
grant select on public.utility_accounts,public.utility_invoices to cohost_runtime;
grant insert(workspace_id,property_id,provider,name,category,invoice_day,payment_due_day,active,notes)
 on public.utility_accounts to cohost_runtime;
grant update(provider,name,category,invoice_day,payment_due_day,active,notes)
 on public.utility_accounts to cohost_runtime;
grant insert(workspace_id,property_id,account_id,billing_month,amount,invoice_received_date,due_date,reviewed_at,reviewed_by,payment_status,paid_date,notes)
 on public.utility_invoices to cohost_runtime;
grant update(amount,invoice_received_date,due_date,reviewed_at,reviewed_by,payment_status,paid_date,notes)
 on public.utility_invoices to cohost_runtime;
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
