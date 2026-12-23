-- Explicit purpose prevents a host's guest-review notes being answered as a
-- private guest message. Existing text, identifiers and history stay intact.
alter table public.guest_response_drafts
 add column purpose text not null default 'formal_issue',
 add column reply_length text not null default 'detailed';

-- This metadata backfill is not a user edit. The migration transaction's table
-- lock prevents concurrent writes while the timestamp-setting trigger is paused;
-- restore it before commit so the existing version tokens remain unchanged.
alter table public.guest_response_drafts disable trigger guest_response_draft_check;
update public.guest_response_drafts
 set purpose=audience
 where audience in ('guest_review','review_reply');
alter table public.guest_response_drafts enable trigger guest_response_draft_check;

-- Old deployments omit purpose on INSERT. Infer only an omitted purpose from
-- their existing audience, so a database-before-code rollout still accepts both
-- legacy review types. Current API callers send and validate explicit purposes.
alter table public.guest_response_drafts alter column purpose drop default;
create function public.default_guest_draft_purpose() returns trigger
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
 if new.purpose is null then
  new.purpose=case when new.audience in ('guest_review','review_reply') then new.audience else 'formal_issue' end;
 end if;
 return new;
end $$;
create trigger guest_draft_purpose_default before insert on public.guest_response_drafts
 for each row execute function public.default_guest_draft_purpose();
revoke all on function public.default_guest_draft_purpose() from public;

alter table public.guest_response_drafts
 add constraint guest_drafts_purpose check(purpose in ('general','inquiry','pre_arrival','in_stay','guest_review','review_reply','formal_issue')),
 add constraint guest_drafts_reply_length check(reply_length in ('one_sentence','brief','detailed')),
 add constraint guest_drafts_purpose_recipient check(
  (purpose in ('general','inquiry','pre_arrival','in_stay') and audience='guest')
  or (purpose in ('guest_review','review_reply') and audience=purpose)
  or (purpose='formal_issue' and audience in ('guest','airbnb_support','vrbo_support','other'))
 );

-- Keep the existing column-scoped INSERT grant current. No broader update or
-- workspace access is introduced; the administrator applies runtime-grants.sql.
