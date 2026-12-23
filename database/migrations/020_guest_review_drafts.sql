-- Reviews share the existing workspace-scoped draft history and authorization.
-- Expanding this check preserves every existing draft and changes no grants.
alter table public.guest_response_drafts
 drop constraint guest_response_drafts_audience_check;
alter table public.guest_response_drafts
 add constraint guest_response_drafts_audience_check
 check(audience in ('guest','airbnb_support','vrbo_support','other','guest_review','review_reply'));
