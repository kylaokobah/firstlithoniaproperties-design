-- Public posting URLs are distinct from private calendar subscription links.
create table public.listing_links (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces on delete cascade,
 property_id uuid not null references public.properties on delete restrict,
 unit_id uuid references public.units on delete restrict,
 platform text not null check(platform in ('airbnb','vrbo')),
 url text not null check(length(url)<=2000),
 label text not null default '' check(length(label)<=100),
 active boolean not null default true,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check((platform='airbnb' and url ~ '^https://www\.airbnb\.(com|co\.uk|ca|com\.au|co\.nz|ie|co\.in|in)/rooms/[1-9][0-9]{0,29}$')
    or (platform='vrbo' and url ~ '^https://www\.vrbo\.com/([1-9][0-9]{0,29}(ha|vb)?|vacation-rentals/p[1-9][0-9]{0,29}(ha|vb)?)$'))
);
create unique index listing_links_active_space on public.listing_links(workspace_id,property_id,coalesce(unit_id,'00000000-0000-0000-0000-000000000000'::uuid),platform) where active;
create index listing_links_workspace on public.listing_links(workspace_id,property_id,unit_id);

create function public.check_listing_link() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare property public.properties;
begin
 select * into property from public.properties where id=new.property_id and workspace_id=new.workspace_id;
 if not found then raise exception 'LISTING: Select a property in this workspace'; end if;
 if (tg_op='INSERT' or new.active) and property.rental_type<>'furnished' then raise exception 'LISTING: Listing links require a furnished property'; end if;
 if new.unit_id is not null then
  if not exists(select 1 from public.units where id=new.unit_id and property_id=new.property_id) then raise exception 'LISTING: Select a room belonging to this property'; end if;
  if (tg_op='INSERT' or new.active) and not property.shared then raise exception 'LISTING: Enable room rentals before adding a room listing link'; end if;
 end if;
 if tg_op='UPDATE' then
  if new.workspace_id is distinct from old.workspace_id or new.property_id is distinct from old.property_id or new.unit_id is distinct from old.unit_id or new.platform is distinct from old.platform then
   raise exception 'LISTING: Property, room, workspace, and platform cannot be reassigned';
  end if;
  new.created_at=old.created_at;
 end if;
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger listing_link_scope before insert or update on public.listing_links for each row execute function public.check_listing_link();
revoke all on public.listing_links from public;
revoke execute on function public.check_listing_link() from public;
