-- External EPOCAR only, after itineraries-community-v2.sql. Apply before frontend deployment.
begin;
do $$ begin perform public.itinerary_require_ready(); end $$;
create or replace function public.itinerary_recommendations_valid(value jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare item jsonb;
begin
 if value is null or jsonb_typeof(value)<>'array' then return false; end if;
 if jsonb_array_length(value)>20 then return false; end if;
 for item in select * from jsonb_array_elements(value) loop
  if jsonb_typeof(item)<>'object' then return false; end if;
  if not (item ?& array['category','name','location','description','map_url']) then return false; end if;
  if jsonb_typeof(item->'category') is distinct from 'string' or item->>'category' not in ('food','experience')
   or jsonb_typeof(item->'name') is distinct from 'string' or length(btrim(item->>'name')) not between 1 and 160
   or jsonb_typeof(item->'location') is distinct from 'string' or length(item->>'location')>300
   or jsonb_typeof(item->'description') is distinct from 'string' or length(item->>'description')>2000
   or jsonb_typeof(item->'map_url') is distinct from 'string' or not public.itinerary_https_url(item->>'map_url')
  then return false; end if;
 end loop;
 return true;
end $$;
revoke all on function public.itinerary_recommendations_valid(jsonb) from public;
grant execute on function public.itinerary_recommendations_valid(jsonb) to anon,authenticated;
alter table public.itineraries add column if not exists recommendations jsonb not null default '[]';
alter table public.itineraries drop constraint if exists itinerary_recommendations_valid;
alter table public.itineraries add constraint itinerary_recommendations_valid check(public.itinerary_recommendations_valid(recommendations));

create or replace function public.itinerary_save(_data jsonb,_revision integer,_scope text default 'mine') returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; row_id uuid:=(_data->>'id')::uuid; old_row public.itineraries; meta public.itinerary_ownership;
 is_new boolean; publish boolean:=(_data->>'published')::boolean; path text:=coalesce(_data->>'cover_path','');
 digest text:=encode(sha256(convert_to(_data::text,'UTF8')),'hex');
begin
 if _scope is null or _scope not in ('mine','admin') or _revision is null then raise exception 'invalid_scope'; end if;
 actor:=public.itinerary_actor(_scope='mine');
 if _scope='admin' and not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 if _scope='mine' and not exists(select 1 from public.itinerary_contributors where user_id=actor) then raise exception 'public_name_required'; end if;
 select * into old_row from public.itineraries where id=row_id for update; is_new:=not found;
 if not is_new then
  select * into strict meta from public.itinerary_ownership where itinerary_id=row_id;
  if _scope='mine' and meta.author_id is distinct from actor then raise exception 'owner_required'; end if;
  if _revision=0 and meta.request_digest=digest then return public.itinerary_projection(row_id,true); end if;
  if old_row.revision<>_revision then raise exception 'stale_revision'; end if;
  if old_row.slug is distinct from _data->>'slug' then raise exception 'immutable_itinerary_address'; end if;
  if meta.state='removed' or (publish and meta.state<>'normal') then raise exception 'content_hidden'; end if;
  if publish and meta.author_id is not null and exists(select 1 from public.account_deletion_log where target_user=meta.author_id and outcome='prepared') then raise exception 'content_hidden'; end if;
 elsif _revision<>0 then raise exception 'stale_revision';
 elsif _scope='mine' then perform public.itinerary_quota(actor,'created',5);
 end if;
 if _scope='mine' and coalesce(_data->>'image_url','')<>'' then raise exception 'private_cover_required'; end if;
 if path<>'' and (not exists(select 1 from storage.objects where bucket_id='itinerary-community-images' and name=path)
  or (_scope='mine' and split_part(path,'/',1)<>actor::text)) then raise exception 'cover_unavailable'; end if;
 if is_new then
  insert into public.itineraries(id,title,slug,summary,content,area,start,finish,vehicles,image_url,map_url,distance_km,duration_minutes,stops,published,cover_path,recommendations)
  values(row_id,btrim(_data->>'title'),_data->>'slug',btrim(_data->>'summary'),_data->>'content',btrim(_data->>'area'),btrim(_data->>'start'),btrim(_data->>'finish'),
   array(select jsonb_array_elements_text(_data->'vehicles')),coalesce(_data->>'image_url',''),_data->>'map_url',(_data->>'distance_km')::numeric,(_data->>'duration_minutes')::integer,_data->'stops',publish,path,coalesce(_data->'recommendations','[]'::jsonb));
  insert into public.itinerary_ownership(itinerary_id,author_id,source,ever_published,request_digest)
   values(row_id,case when _scope='mine' then actor else null end,case when _scope='mine' then 'community' else 'editorial' end,publish,digest);
 else
  update public.itineraries set title=btrim(_data->>'title'),summary=btrim(_data->>'summary'),content=_data->>'content',area=btrim(_data->>'area'),
   start=btrim(_data->>'start'),finish=btrim(_data->>'finish'),vehicles=array(select jsonb_array_elements_text(_data->'vehicles')),
   image_url=coalesce(_data->>'image_url',''),map_url=_data->>'map_url',distance_km=(_data->>'distance_km')::numeric,duration_minutes=(_data->>'duration_minutes')::integer,
   stops=_data->'stops',published=publish,cover_path=path,
   recommendations=case when _data ? 'recommendations' then _data->'recommendations' else recommendations end where id=row_id;
  update public.itinerary_ownership set ever_published=ever_published or publish,request_digest=digest where itinerary_id=row_id;
 end if;
 insert into public.itinerary_audit(actor,itinerary_id,action) values(actor,row_id,case when is_new then 'created' else 'saved' end);
 return public.itinerary_projection(row_id,true);
end $$;

NOTIFY pgrst, 'reload schema';
commit;
