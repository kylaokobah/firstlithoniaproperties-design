-- This is a dedicated application database. Browser clients never connect to PostgreSQL.
-- The migration credential owns objects; the separate runtime credential receives explicit grants.
revoke create on schema public from public;
revoke all on all tables in schema public from public;
revoke execute on all functions in schema public from public;
alter default privileges in schema public revoke all on tables from public;
alter default privileges in schema public revoke execute on functions from public;
