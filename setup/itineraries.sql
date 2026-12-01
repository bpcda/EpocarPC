-- External EPOCAR project only. Editorial exception: dashboard-managed itineraries.
begin;
create or replace function public.itinerary_https_url(value text) returns boolean
language sql immutable set search_path='' as $$
 select value is not null and length(value)<=2000 and
 (value='' or (value ~ '^https://[^/@[:space:]<>"\\]+([/:?#][^[:space:]<>"\\]*)?$'
   and value !~ '^https://[^/?#]*@'))
$$;
create or replace function public.itinerary_stops_valid(value jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare item jsonb;
begin
 if value is null or jsonb_typeof(value)<>'array' then return false; end if;
 if jsonb_array_length(value)>50 then return false; end if;
 for item in select * from jsonb_array_elements(value) loop
  if jsonb_typeof(item)<>'object' then return false; end if;
  if not (item ?& array['name','location','description','map_url']) then return false; end if;
  if jsonb_typeof(item->'name') is distinct from 'string' or length(btrim(item->>'name')) not between 1 and 160
   or jsonb_typeof(item->'location') is distinct from 'string' or length(item->>'location')>300
   or jsonb_typeof(item->'description') is distinct from 'string' or length(item->>'description')>2000
   or jsonb_typeof(item->'map_url') is distinct from 'string' or not public.itinerary_https_url(item->>'map_url')
  then return false; end if;
 end loop;
 return true;
end $$;

create table if not exists public.itineraries (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 160),
 slug text not null unique check(length(slug)<=160 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 summary text not null default '' check(length(summary)<=500),
 content text not null default '' check(length(content)<=50000),
 area text not null default '' check(length(area)<=160),
 start text not null default '' check(length(start)<=300),
 finish text not null default '' check(length(finish)<=300),
 vehicles text[] not null default '{}' check(vehicles <@ array['auto','moto','vespa']::text[] and cardinality(vehicles)<=3 and array_position(vehicles,null) is null),
 image_url text not null default '' check(public.itinerary_https_url(image_url)),
 map_url text not null default '' check(public.itinerary_https_url(map_url)),
 distance_km numeric check(distance_km>0 and distance_km<=100000),
 duration_minutes integer check(duration_minutes>0 and duration_minutes<=100000),
 stops jsonb not null default '[]' check(public.itinerary_stops_valid(stops)),
 published boolean not null default false,
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 search_text text generated always as (title || ' ' || area) stored,
 check (not published or (btrim(summary)<>'' and btrim(start)<>'' and btrim(finish)<>'' and map_url<>''
   and btrim(regexp_replace(replace(content,'&nbsp;',' '),'<[^>]*>','','g'))<>''))
);
alter table public.itineraries enable row level security;
revoke all on public.itineraries from public,anon,authenticated;
grant select on public.itineraries to anon,authenticated;
grant insert(id,title,slug,summary,content,area,start,finish,vehicles,image_url,map_url,distance_km,duration_minutes,stops,published),
 update(title,summary,content,area,start,finish,vehicles,image_url,map_url,distance_km,duration_minutes,stops,published),delete
 on public.itineraries to authenticated;
drop policy if exists itinerary_public_read on public.itineraries;
create policy itinerary_public_read on public.itineraries for select to anon,authenticated using(published);
drop policy if exists itinerary_admin on public.itineraries;
create policy itinerary_admin on public.itineraries for all to authenticated
 using(public.has_role(auth.uid(),'admin')) with check(public.has_role(auth.uid(),'admin'));
create or replace function public.itinerary_revision() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.slug is distinct from old.slug or new.id is distinct from old.id then raise exception 'immutable_itinerary_address'; end if;
 new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
 return new;
end $$;
drop trigger if exists itinerary_revision on public.itineraries;
create trigger itinerary_revision before update on public.itineraries for each row execute function public.itinerary_revision();
revoke all on function public.itinerary_revision() from public,anon,authenticated;
revoke all on function public.itinerary_https_url(text),public.itinerary_stops_valid(jsonb) from public;
grant execute on function public.itinerary_https_url(text),public.itinerary_stops_valid(jsonb) to anon,authenticated;
commit;
