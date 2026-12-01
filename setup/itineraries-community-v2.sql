-- External EPOCAR only, after itineraries.sql and account-deletion-v12.sql.
-- No seed, remote deployment or Treasury mutation. Deploy the matching frontend after this migration.
begin;
do $$ begin
 if to_regprocedure('public.account_deletion_status(uuid)') is null
 or to_regprocedure('public.account_deletion_prepare(uuid,uuid,text)') is null
 or to_regprocedure('public.account_deletion_finalize(uuid,uuid,text,text)') is null then
  raise exception 'account_deletion_v12_required';
 end if;
end $$;

alter table public.itineraries add column if not exists cover_path text not null default '' check(length(cover_path)<=250);
create table if not exists public.itinerary_contributors (
 user_id uuid primary key references auth.users on delete cascade,
 display_name text not null check(length(btrim(display_name)) between 2 and 60)
);
create table if not exists public.itinerary_ownership (
 itinerary_id uuid primary key references public.itineraries on delete cascade,
 author_id uuid references auth.users on delete set null,
 source text not null check(source in ('editorial','community','adopted')),
 state text not null default 'normal' check(state in ('normal','hidden','removed','orphan')),
 ever_published boolean not null default false,
 request_digest text not null default ''
);
insert into public.itinerary_ownership(itinerary_id,source,ever_published)
 select id,'editorial',published from public.itineraries on conflict do nothing;
create table if not exists public.itinerary_reviews (
 id uuid primary key,
 itinerary_id uuid not null references public.itineraries on delete cascade,
 user_id uuid not null references auth.users on delete cascade,
 score integer not null check(score between 1 and 5),
 comment text not null default '' check(length(comment)<=2000),
 hidden boolean not null default false, deleted boolean not null default false,
 revision integer not null default 1,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(itinerary_id,user_id)
);
create table if not exists public.itinerary_reports (
 id uuid primary key,
 reporter_id uuid references auth.users on delete set null,
 itinerary_id uuid not null references public.itineraries on delete cascade,
 review_id uuid references public.itinerary_reviews on delete cascade,
 reason text not null check(reason in ('spam','inappropriate','incorrect','other')),
 note text not null default '' check(length(note)<=1000),
 resolved boolean not null default false,revision integer not null default 1,
 created_at timestamptz not null default now()
);
create unique index if not exists itinerary_open_report on public.itinerary_reports
 (reporter_id,itinerary_id,coalesce(review_id,'00000000-0000-0000-0000-000000000000'::uuid)) where not resolved;
create table if not exists public.itinerary_audit (
 id bigint generated always as identity primary key,
 actor uuid, itinerary_id uuid, review_id uuid, action text not null,
 reason text not null default '' check(length(reason)<=1000),created_at timestamptz not null default now()
);
create index if not exists itinerary_audit_quota on public.itinerary_audit(actor,action,created_at);
create index if not exists itinerary_reviews_visible on public.itinerary_reviews(itinerary_id) where not hidden and not deleted;
create index if not exists itinerary_author on public.itinerary_ownership(author_id);
alter table public.itinerary_contributors enable row level security;
alter table public.itinerary_ownership enable row level security;
alter table public.itinerary_reviews enable row level security;
alter table public.itinerary_reports enable row level security;
alter table public.itinerary_audit enable row level security;
revoke all on public.itinerary_contributors,public.itinerary_ownership,public.itinerary_reviews,public.itinerary_reports,public.itinerary_audit from public,anon,authenticated;
revoke insert,update,delete on public.itineraries from authenticated;
-- Revoke v1 column-level grants too; table-level REVOKE does not remove them.
revoke insert(id,title,slug,summary,content,area,start,finish,vehicles,image_url,map_url,distance_km,duration_minutes,stops,published),
 update(title,summary,content,area,start,finish,vehicles,image_url,map_url,distance_km,duration_minutes,stops,published)
 on public.itineraries from authenticated;

create or replace function public.itinerary_is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.has_role(auth.uid(),'admin'),false)
$$;
create or replace function public.itinerary_can_contribute() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null)
 and not exists(select 1 from public.account_deletion_log where target_user=auth.uid() and outcome in ('prepared','deleted','already_deleted'))
$$;
create or replace function public.itinerary_actor(_verified boolean default true) returns uuid language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'session_required'; end if;
 perform public.itinerary_require_ready();
 -- Serialize short community writes with account retirement, including FK cascades.
 perform pg_advisory_xact_lock(hashtext('itinerary-community'));
 perform pg_advisory_xact_lock(hashtextextended('itinerary-user:'||auth.uid()::text,0));
 if _verified and not public.itinerary_can_contribute() then raise exception 'verified_email_required'; end if;
 return auth.uid();
end $$;


create or replace function public.itinerary_quota(_actor uuid,_action text,_limit integer) returns void language plpgsql security definer set search_path='' as $$
begin
 if (select count(*) from public.itinerary_audit where actor=_actor and action=_action and created_at>now()-interval '24 hours')>=_limit then raise exception 'daily_limit'; end if;
end $$;
create or replace function public.itinerary_audit_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'immutable_audit'; end $$;
drop trigger if exists itinerary_audit_immutable on public.itinerary_audit;
create trigger itinerary_audit_immutable before update or delete on public.itinerary_audit for each row execute function public.itinerary_audit_immutable();
create or replace function public.itinerary_identity() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('display_name',(select display_name from public.itinerary_contributors where user_id=auth.uid()),'verified',public.itinerary_can_contribute())
$$;
create or replace function public.itinerary_set_name(_name text) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor();
begin
 insert into public.itinerary_contributors values(actor,btrim(_name)) on conflict(user_id) do update set display_name=excluded.display_name;
end $$;
create or replace function public.itinerary_projection(_id uuid,_private boolean default false) returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(i)||jsonb_build_object('source',o.source,'author_name',case o.source when 'editorial' then 'Redazione Epocar' when 'adopted' then 'Proposto da un utente della community' else coalesce(c.display_name,'Utente della community') end,
 'is_owner',coalesce(o.author_id=auth.uid(),false),'community_state',case when _private then o.state else 'normal' end,
 'rating_average',(select round(avg(score),1) from public.itinerary_reviews where itinerary_id=i.id and not hidden and not deleted),
 'rating_count',(select count(*) from public.itinerary_reviews where itinerary_id=i.id and not hidden and not deleted))
 from public.itineraries i join public.itinerary_ownership o on o.itinerary_id=i.id
 left join public.itinerary_contributors c on c.user_id=o.author_id where i.id=_id
$$;
create or replace function public.itinerary_list(_scope text default 'public',_page integer default 0,_search text default '',_vehicle text default '',_status text default '',_source text default '') returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if _scope not in ('public','mine','admin') or _scope is null or _page is null or _page<0 then raise exception 'invalid_scope'; end if;
 if _scope='admin' and not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 if _scope='mine' and auth.uid() is null then raise exception 'session_required'; end if;
 with filtered as (
  select i.id,i.title from public.itineraries i join public.itinerary_ownership o on o.itinerary_id=i.id
  where (case _scope when 'public' then i.published and o.state='normal' when 'mine' then o.author_id=auth.uid() else true end)
   and (_search='' or position(lower(_search) in lower(i.search_text))>0)
   and (_vehicle='' or _vehicle=any(i.vehicles))
   and (_source='' or (_source='community' and o.source='community') or (_source='editorial' and o.source in ('editorial','adopted')))
   and (case _status when 'draft' then not i.published and o.state='normal' when 'published' then i.published and o.state='normal' when 'hidden' then o.state='hidden' when 'orphan' then o.state='orphan' when 'removed' then o.state='removed' else true end)
 ), page as(select * from filtered order by title,id offset _page::bigint*24 limit 24)
 select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(public.itinerary_projection(id,_scope<>'public') order by title,id) from page),'[]')) into result;
 return result;
end $$;
create or replace function public.itinerary_get(_value text,_scope text default 'public') returns jsonb language plpgsql stable security definer set search_path='' as $$
declare row_id uuid;
begin
 if _scope is null or _scope not in ('public','mine','admin') then raise exception 'invalid_scope'; end if;
 if _scope='admin' and not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 select i.id into row_id from public.itineraries i join public.itinerary_ownership o on o.itinerary_id=i.id
 where (case when _scope='public' then i.slug=_value and i.published and o.state='normal'
 when _scope='mine' then i.id::text=_value and o.author_id=auth.uid() else i.id::text=_value end);
 return public.itinerary_projection(row_id,_scope<>'public');
end $$;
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
  insert into public.itineraries(id,title,slug,summary,content,area,start,finish,vehicles,image_url,map_url,distance_km,duration_minutes,stops,published,cover_path)
  values(row_id,btrim(_data->>'title'),_data->>'slug',btrim(_data->>'summary'),_data->>'content',btrim(_data->>'area'),btrim(_data->>'start'),btrim(_data->>'finish'),
   array(select jsonb_array_elements_text(_data->'vehicles')),coalesce(_data->>'image_url',''),_data->>'map_url',(_data->>'distance_km')::numeric,(_data->>'duration_minutes')::integer,_data->'stops',publish,path);
  insert into public.itinerary_ownership(itinerary_id,author_id,source,ever_published,request_digest)
   values(row_id,case when _scope='mine' then actor else null end,case when _scope='mine' then 'community' else 'editorial' end,publish,digest);
 else
  update public.itineraries set title=btrim(_data->>'title'),summary=btrim(_data->>'summary'),content=_data->>'content',area=btrim(_data->>'area'),
   start=btrim(_data->>'start'),finish=btrim(_data->>'finish'),vehicles=array(select jsonb_array_elements_text(_data->'vehicles')),
   image_url=coalesce(_data->>'image_url',''),map_url=_data->>'map_url',distance_km=(_data->>'distance_km')::numeric,duration_minutes=(_data->>'duration_minutes')::integer,
   stops=_data->'stops',published=publish,cover_path=path where id=row_id;
  update public.itinerary_ownership set ever_published=ever_published or publish,request_digest=digest where itinerary_id=row_id;
 end if;
 insert into public.itinerary_audit(actor,itinerary_id,action) values(actor,row_id,case when is_new then 'created' else 'saved' end);
 return public.itinerary_projection(row_id,true);
end $$;
create or replace function public.itinerary_remove(_id uuid,_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor(not public.itinerary_is_admin()); meta public.itinerary_ownership; r public.itineraries;
begin
 select * into strict r from public.itineraries where id=_id for update;
 select * into strict meta from public.itinerary_ownership where itinerary_id=_id;
 if not public.itinerary_is_admin() and meta.author_id is distinct from actor then raise exception 'owner_required'; end if;
 if r.revision is distinct from _revision then raise exception 'stale_revision'; end if;
 if meta.ever_published then
  update public.itinerary_ownership set state='removed' where itinerary_id=_id;
  update public.itineraries set published=false where id=_id;
 else delete from public.itineraries where id=_id;
 end if;
 insert into public.itinerary_audit(actor,itinerary_id,action) values(actor,_id,'removed');
end $$;

create or replace function public.itinerary_review_save(_id uuid,_itinerary uuid,_score integer,_comment text,_revision integer) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor(); r public.itinerary_reviews; owner_id uuid;
begin
 if not exists(select 1 from public.itinerary_contributors where user_id=actor) then raise exception 'public_name_required'; end if;
 if not exists(select 1 from public.itineraries where id=_itinerary and published) then raise exception 'itinerary_unavailable'; end if;
 select author_id into owner_id from public.itinerary_ownership where itinerary_id=_itinerary;
 if owner_id=actor then raise exception 'self_review'; end if;
 select * into r from public.itinerary_reviews where itinerary_id=_itinerary and user_id=actor for update;
 if found then
  if r.hidden then raise exception 'content_hidden'; end if;
  if r.id=_id and not r.deleted and r.score=_score and r.comment=btrim(_comment) then return r.id; end if;
  if r.id is distinct from _id or r.revision is distinct from _revision then raise exception 'stale_revision'; end if;
 elsif _revision is distinct from 0 then raise exception 'stale_revision'; end if;
 perform public.itinerary_quota(actor,'review_saved',50);
 if r.id is null then
  insert into public.itinerary_reviews(id,itinerary_id,user_id,score,comment) values(_id,_itinerary,actor,_score,btrim(_comment));
 else
  update public.itinerary_reviews set score=_score,comment=btrim(_comment),deleted=false,revision=revision+1,updated_at=now() where id=r.id;
 end if;
 insert into public.itinerary_audit(actor,itinerary_id,review_id,action) values(actor,_itinerary,_id,'review_saved');
 return _id;
end $$;
create or replace function public.itinerary_review_remove(_id uuid,_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor(); r public.itinerary_reviews;
begin
 select * into strict r from public.itinerary_reviews where id=_id for update;
 if r.user_id<>actor then raise exception 'owner_required'; end if;
 if r.revision is distinct from _revision then raise exception 'stale_revision'; end if;
 if r.deleted then return; end if;
 update public.itinerary_reviews set deleted=true,comment='',revision=revision+1,updated_at=now() where id=_id;
 insert into public.itinerary_audit(actor,itinerary_id,review_id,action) values(actor,r.itinerary_id,_id,'review_removed');
end $$;
create or replace function public.itinerary_feedback(_itinerary uuid,_page integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if _page is null or _page<0 then raise exception 'invalid_page'; end if;
 if not exists(select 1 from public.itineraries where id=_itinerary and published) then raise exception 'itinerary_unavailable'; end if;
 return jsonb_build_object(
  'count',(select count(*) from public.itinerary_reviews where itinerary_id=_itinerary and not hidden and not deleted),
  'mine',(select jsonb_build_object('id',id,'score',score,'comment',comment,'revision',revision,'hidden',hidden,'deleted',deleted) from public.itinerary_reviews where itinerary_id=_itinerary and user_id=auth.uid()),
  'rows',coalesce((select jsonb_agg(to_jsonb(items)) from (
   select r.id,r.score,r.comment,r.created_at,r.updated_at,c.display_name as author_name,r.user_id=auth.uid() as is_mine
   from public.itinerary_reviews r join public.itinerary_contributors c on c.user_id=r.user_id
   where r.itinerary_id=_itinerary and not r.hidden and not r.deleted order by r.created_at desc,r.id offset _page::bigint*24 limit 24
  ) items),'[]'));
end $$;
create or replace function public.itinerary_report(_id uuid,_itinerary uuid,_review uuid,_reason text,_note text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor(); prior uuid;
begin
 if not exists(select 1 from public.itineraries where id=_itinerary and published) then raise exception 'itinerary_unavailable'; end if;
 if _review is not null and not exists(select 1 from public.itinerary_reviews where id=_review and itinerary_id=_itinerary and not hidden and not deleted) then raise exception 'review_unavailable'; end if;
 select id into prior from public.itinerary_reports where reporter_id=actor and itinerary_id=_itinerary and review_id is not distinct from _review and not resolved;
 if found then return prior; end if;
 -- A network retry of an already resolved report must not create another report.
 select id into prior from public.itinerary_reports where id=_id and reporter_id=actor and itinerary_id=_itinerary and review_id is not distinct from _review;
 if found then return prior; end if;
 perform public.itinerary_quota(actor,'report_created',20);
 insert into public.itinerary_reports(id,reporter_id,itinerary_id,review_id,reason,note) values(_id,actor,_itinerary,_review,_reason,btrim(_note));
 insert into public.itinerary_audit(actor,itinerary_id,review_id,action) values(actor,_itinerary,_review,'report_created');
 return _id;
end $$;
create or replace function public.itinerary_report_list(_page integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 if _page is null or _page<0 then raise exception 'invalid_page'; end if;
 return jsonb_build_object('count',(select count(*) from public.itinerary_reports where not resolved),
 'rows',coalesce((select jsonb_agg(to_jsonb(items)) from (
  select r.id,r.itinerary_id,r.review_id,r.reason,r.note,r.revision,r.created_at,i.title,i.slug,i.revision as itinerary_revision,
   v.comment,v.score,v.revision as review_revision,v.hidden as review_hidden,o.state as community_state,c.display_name as reporter_name
  from public.itinerary_reports r join public.itineraries i on i.id=r.itinerary_id join public.itinerary_ownership o on o.itinerary_id=i.id
  left join public.itinerary_reviews v on v.id=r.review_id left join public.itinerary_contributors c on c.user_id=r.reporter_id
  where not r.resolved order by r.created_at,r.id offset _page::bigint*24 limit 24) items),'[]'));
end $$;
create or replace function public.itinerary_report_resolve(_id uuid,_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor(false); r public.itinerary_reports;
begin
 if not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 update public.itinerary_reports set resolved=true,revision=revision+1 where id=_id and revision=_revision and not resolved returning * into r;
 if not found then raise exception 'stale_revision'; end if;
 insert into public.itinerary_audit(actor,itinerary_id,review_id,action) values(actor,r.itinerary_id,r.review_id,'report_resolved');
end $$;
create or replace function public.itinerary_moderate(_itinerary uuid,_review uuid,_revision integer,_hide boolean,_reason text) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor(false); r public.itineraries; meta public.itinerary_ownership;
begin
 if not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 if _hide is null or length(btrim(coalesce(_reason,''))) not between 1 and 1000 then raise exception 'reason_required'; end if;
 if _review is null then
  select * into strict r from public.itineraries where id=_itinerary for update;
  select * into strict meta from public.itinerary_ownership where itinerary_id=_itinerary;
  if r.revision is distinct from _revision then raise exception 'stale_revision'; end if;
  if meta.state='orphan' then raise exception 'adoption_required'; end if;
  update public.itinerary_ownership set state=case when _hide then 'hidden' else 'normal' end where itinerary_id=_itinerary;
  update public.itineraries set published=false where id=_itinerary;
 else
  update public.itinerary_reviews set hidden=_hide,revision=revision+1,updated_at=now() where id=_review and itinerary_id=_itinerary and revision=_revision;
  if not found then raise exception 'stale_revision'; end if;
 end if;
 insert into public.itinerary_audit(actor,itinerary_id,review_id,action,reason) values(actor,_itinerary,_review,case when _hide then 'hidden' else 'restored' end,btrim(_reason));
end $$;
create or replace function public.itinerary_adopt(_id uuid,_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.itinerary_actor(false); meta public.itinerary_ownership; r public.itineraries;
begin
 if not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 select * into strict r from public.itineraries where id=_id for update;
 select * into strict meta from public.itinerary_ownership where itinerary_id=_id;
 if meta.state<>'orphan' or meta.author_id is not null then raise exception 'adoption_unavailable'; end if;
 if r.revision is distinct from _revision then raise exception 'stale_revision'; end if;
 update public.itinerary_ownership set source='adopted',state='normal' where itinerary_id=_id;
 update public.itineraries set published=false where id=_id;
 insert into public.itinerary_audit(actor,itinerary_id,action,reason) values(actor,_id,'adopted','Proposto da un utente della community');
end $$;
create or replace function public.itinerary_history(_id uuid,_page integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.itinerary_is_admin() then raise exception 'admin_required'; end if;
 if _page is null or _page<0 then raise exception 'invalid_page'; end if;
 return jsonb_build_object('count',(select count(*) from public.itinerary_audit where itinerary_id=_id),
 'rows',coalesce((select jsonb_agg(to_jsonb(items)) from(select id,action,reason,created_at from public.itinerary_audit where itinerary_id=_id order by id desc offset _page::bigint*24 limit 24) items),'[]'));
end $$;

create or replace function public.itinerary_cover_readable(_path text) returns boolean language sql stable security definer set search_path='' as $$
 select public.itinerary_is_admin() or (auth.uid() is not null and split_part(_path,'/',1)=auth.uid()::text)
 or exists(select 1 from public.itineraries i join public.itinerary_ownership o on o.itinerary_id=i.id where i.cover_path=_path and i.published and o.state='normal')
$$;
create or replace function public.itinerary_cover_unused(_path text) returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.itineraries where cover_path=_path)
$$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('itinerary-community-images','itinerary-community-images',false,5242880,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
do $$ begin
 if (select public or file_size_limit is distinct from 5242880 or allowed_mime_types is distinct from array['image/jpeg','image/png','image/webp'] from storage.buckets where id='itinerary-community-images') then raise exception 'private_itinerary_bucket_required'; end if;
end $$;
drop policy if exists itinerary_cover_read on storage.objects;
create policy itinerary_cover_read on storage.objects for select to anon,authenticated using(bucket_id='itinerary-community-images' and public.itinerary_cover_readable(name));
drop policy if exists itinerary_cover_private on storage.objects;
create policy itinerary_cover_private on storage.objects as restrictive for select to public using(bucket_id<>'itinerary-community-images' or public.itinerary_cover_readable(name));
drop policy if exists itinerary_cover_upload on storage.objects;
create policy itinerary_cover_upload on storage.objects for insert to authenticated with check(bucket_id='itinerary-community-images' and public.itinerary_can_contribute() and split_part(name,'/',1)=auth.uid()::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');
drop policy if exists itinerary_cover_upload_guard on storage.objects;
create policy itinerary_cover_upload_guard on storage.objects as restrictive for insert to public with check(bucket_id<>'itinerary-community-images' or (public.itinerary_can_contribute() and split_part(name,'/',1)=auth.uid()::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'));
drop policy if exists itinerary_cover_no_update on storage.objects;
create policy itinerary_cover_no_update on storage.objects as restrictive for update to public using(bucket_id<>'itinerary-community-images') with check(bucket_id<>'itinerary-community-images');
drop policy if exists itinerary_cover_delete on storage.objects;
create policy itinerary_cover_delete on storage.objects for delete to authenticated using(bucket_id='itinerary-community-images' and split_part(name,'/',1)=auth.uid()::text and public.itinerary_cover_unused(name));
drop policy if exists itinerary_cover_delete_guard on storage.objects;
create policy itinerary_cover_delete_guard on storage.objects as restrictive for delete to public using(bucket_id<>'itinerary-community-images' or (auth.uid() is not null and split_part(name,'/',1)=auth.uid()::text and public.itinerary_cover_unused(name)));

create or replace function public.itinerary_retire_prepare(_target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('itinerary-community'));
 perform pg_advisory_xact_lock(hashtextextended('itinerary-user:'||_target::text,0));
 update public.itineraries set published=false where published and id in(select itinerary_id from public.itinerary_ownership where author_id=_target and source='community');
end $$;
create or replace function public.itinerary_account_deleting() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('itinerary-community'));
 perform public.itinerary_retire_prepare(old.id);
 return old;
end $$;
drop trigger if exists itinerary_account_deleting on auth.users;
create trigger itinerary_account_deleting before delete on auth.users for each row execute function public.itinerary_account_deleting();
create or replace function public.itinerary_orphan() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.author_id is not null and new.author_id is null and old.source='community' then
  if old.ever_published then
   new.state:=case when old.state='removed' then 'removed' else 'orphan' end;
   update public.itineraries set published=false where id=new.itinerary_id;
   insert into public.itinerary_audit(itinerary_id,action) values(new.itinerary_id,'orphaned');
  else
   -- Delete never-published drafts after this FK update completes (AFTER trigger below).
   new.state:='removed';
  end if;
 end if;
 return new;
end $$;
create or replace function public.itinerary_discard_orphan_draft() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.author_id is not null and new.author_id is null and new.source='community' and not new.ever_published then
  delete from public.itineraries where id=new.itinerary_id;
 end if;
 return null;
end $$;
drop trigger if exists itinerary_orphan on public.itinerary_ownership;
create trigger itinerary_orphan before update of author_id on public.itinerary_ownership for each row execute function public.itinerary_orphan();
drop trigger if exists itinerary_discard_orphan_draft on public.itinerary_ownership;
create trigger itinerary_discard_orphan_draft after update of author_id on public.itinerary_ownership for each row execute function public.itinerary_discard_orphan_draft();

create or replace function public.itinerary_require_ready() returns void language plpgsql stable security definer set search_path='' as $$
declare item text; proc regprocedure;
begin
 foreach item in array array['itinerary_contributors','itinerary_ownership','itinerary_reviews','itinerary_reports','itinerary_audit'] loop
  if not exists(select 1 from pg_class where oid=to_regclass('public.'||item) and relrowsecurity)
  or has_table_privilege('anon','public.'||item,'SELECT') or has_table_privilege('authenticated','public.'||item,'SELECT') then raise exception 'itinerary_schema_not_ready'; end if;
 end loop;
 foreach item in array array['public.itinerary_retire_prepare(uuid)','public.itinerary_orphan()','public.itinerary_discard_orphan_draft()','public.itinerary_account_deleting()'] loop
  proc:=to_regprocedure(item);
  if proc is null then raise exception 'itinerary_schema_not_ready'; end if;
  if has_function_privilege('anon',proc,'EXECUTE') or has_function_privilege('authenticated',proc,'EXECUTE') then raise exception 'itinerary_schema_not_ready'; end if;
 end loop;
 if not has_function_privilege('service_role','public.itinerary_retire_prepare(uuid)','EXECUTE')
 or not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='itinerary_account_deleting' and tgenabled='O')
 or not exists(select 1 from pg_trigger where tgrelid='public.itinerary_ownership'::regclass and tgname='itinerary_orphan' and tgenabled='O')
 or not exists(select 1 from pg_trigger where tgrelid='public.itinerary_ownership'::regclass and tgname='itinerary_discard_orphan_draft' and tgenabled='O')
 or not exists(select 1 from pg_constraint where conrelid='public.itinerary_ownership'::regclass and contype='f' and confrelid='auth.users'::regclass and confdeltype='n')
 or not exists(select 1 from pg_constraint where conrelid='public.itinerary_reviews'::regclass and contype='f' and confrelid='auth.users'::regclass and confdeltype='c')
 or not exists(select 1 from pg_constraint where conrelid='public.itinerary_contributors'::regclass and contype='f' and confrelid='auth.users'::regclass and confdeltype='c')
 then raise exception 'itinerary_schema_not_ready'; end if;
 foreach item in array array['public.itinerary_set_name(text)','public.itinerary_save(jsonb,integer,text)','public.itinerary_remove(uuid,integer)','public.itinerary_review_save(uuid,uuid,integer,text,integer)','public.itinerary_review_remove(uuid,integer)','public.itinerary_report(uuid,uuid,uuid,text,text)','public.itinerary_report_list(integer)','public.itinerary_report_resolve(uuid,integer)','public.itinerary_moderate(uuid,uuid,integer,boolean,text)','public.itinerary_adopt(uuid,integer)','public.itinerary_history(uuid,integer)'] loop
  proc:=to_regprocedure(item);
  if proc is null then raise exception 'itinerary_schema_not_ready'; end if;
  if not has_function_privilege('authenticated',proc,'EXECUTE') or has_function_privilege('anon',proc,'EXECUTE')
   or not (select prosecdef from pg_proc where oid=proc) then raise exception 'itinerary_schema_not_ready'; end if;
 end loop;
 if not exists(select 1 from pg_trigger where tgrelid='public.itinerary_audit'::regclass and tgname='itinerary_audit_immutable' and tgenabled='O')
 or not exists(select 1 from storage.buckets where id='itinerary-community-images' and not public)
 or not exists(select 1 from pg_policy where polrelid='storage.objects'::regclass and polname='itinerary_cover_private' and not polpermissive)
 then raise exception 'itinerary_schema_not_ready'; end if;
end $$;
create or replace function public.itinerary_capabilities() returns integer language plpgsql stable security definer set search_path='' as $$
begin perform public.itinerary_require_ready(); return 2; end $$;

-- Deny default function EXECUTE; explicitly expose only scoped entrypoints.
do $$ declare p record; begin
 for p in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace and proname in (
 'itinerary_is_admin','itinerary_can_contribute','itinerary_actor','itinerary_quota','itinerary_audit_immutable','itinerary_identity','itinerary_set_name','itinerary_projection','itinerary_list','itinerary_get','itinerary_save','itinerary_remove','itinerary_review_save','itinerary_review_remove','itinerary_feedback','itinerary_report','itinerary_report_list','itinerary_report_resolve','itinerary_moderate','itinerary_adopt','itinerary_history','itinerary_cover_readable','itinerary_cover_unused','itinerary_retire_prepare','itinerary_account_deleting','itinerary_orphan','itinerary_discard_orphan_draft','itinerary_require_ready','itinerary_capabilities') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',p.signature);
 end loop;
end $$;
grant execute on function public.itinerary_list(text,integer,text,text,text,text),public.itinerary_get(text,text),public.itinerary_feedback(uuid,integer),public.itinerary_capabilities(),public.itinerary_can_contribute(),public.itinerary_cover_readable(text) to anon,authenticated;
grant execute on function public.itinerary_identity(),public.itinerary_set_name(text),public.itinerary_save(jsonb,integer,text),public.itinerary_remove(uuid,integer),
 public.itinerary_review_save(uuid,uuid,integer,text,integer),public.itinerary_review_remove(uuid,integer),public.itinerary_report(uuid,uuid,uuid,text,text),public.itinerary_report_list(integer),public.itinerary_report_resolve(uuid,integer),public.itinerary_moderate(uuid,uuid,integer,boolean,text),public.itinerary_adopt(uuid,integer),public.itinerary_history(uuid,integer),public.itinerary_cover_unused(text) to authenticated;
grant execute on function public.itinerary_retire_prepare(uuid) to service_role;

-- Account deletion keeps v12 signatures and protections unchanged.
CREATE OR REPLACE FUNCTION public.account_deletion_status(_target uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _app text; _member boolean := false; _admin boolean; _admins int;
BEGIN
  PERFORM public.itinerary_require_ready();
  -- Fail closed before data cleanup when the RPC installation is incomplete.
  IF to_regprocedure('public.account_deletion_prepare(uuid,uuid,text)') IS NULL
     OR to_regprocedure('public.account_deletion_finalize(uuid,uuid,text,text)') IS NULL THEN
    RAISE EXCEPTION 'account_deletion_schema_not_ready';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.account_deletion_prepare(uuid,uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.account_deletion_finalize(uuid,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'account_deletion_schema_not_ready';
  END IF;
  IF (SELECT proargnames FROM pg_proc WHERE oid = 'public.account_deletion_prepare(uuid,uuid,text)'::regprocedure)
      IS DISTINCT FROM ARRAY['_actor','_target','_mode']::text[]
     OR (SELECT proargnames FROM pg_proc WHERE oid = 'public.account_deletion_finalize(uuid,uuid,text,text)'::regprocedure)
      IS DISTINCT FROM ARRAY['_actor','_target','_mode','_outcome']::text[] THEN
    RAISE EXCEPTION 'account_deletion_schema_not_ready';
  END IF;
  IF to_regclass('public.membership_applications') IS NOT NULL THEN
    EXECUTE 'SELECT status FROM public.membership_applications WHERE user_id = $1' INTO _app USING _target;
  END IF;
  IF to_regclass('public.member_public_status') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.member_public_status WHERE user_id = $1)' INTO _member USING _target;
  END IF;
  IF NOT _member AND to_regclass('public.association_members') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.association_members WHERE user_id = $1)' INTO _member USING _target;
  END IF;
  _admin := public.has_role(_target, 'admin');
  SELECT count(*) INTO _admins FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id WHERE ur.role = 'admin';
  RETURN jsonb_build_object(
    'exists', EXISTS (SELECT 1 FROM auth.users WHERE id = _target),
    'application_status', _app,
    'is_member', _member OR coalesce(_app = 'approved', false),
    'is_admin', _admin,
    'last_admin', _admin AND _admins <= 1);
END $$;

CREATE OR REPLACE FUNCTION public.account_deletion_prepare(_actor uuid, _target uuid, _mode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _st jsonb; _previous public.account_deletion_log; _email text; _app text; _draft_file text; _app_outcome text := 'none';
BEGIN
  IF _mode NOT IN ('self','admin') OR (_mode = 'self' AND _actor <> _target) THEN RAISE EXCEPTION 'invalid'; END IF;
  IF _mode = 'admin' AND NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'forbidden'; END IF;
  -- Serialize last-admin checks across different target accounts too.
  PERFORM pg_advisory_xact_lock(hashtext('account_deletion:admins'));
  -- Serializza richieste concorrenti (doppio click / retry) sullo stesso account.
  PERFORM pg_advisory_xact_lock(hashtext('account_deletion:' || _target::text));
  _st := public.account_deletion_status(_target);
  IF NOT (_st->>'exists')::boolean THEN RETURN _st || jsonb_build_object('outcome','already_deleted'); END IF;
  IF (_st->>'last_admin')::boolean THEN
    INSERT INTO public.account_deletion_log (actor, target_user, mode, outcome, detail) VALUES (_actor, _target, _mode, 'refused', 'last_admin');
    RAISE EXCEPTION 'last_admin';
  END IF;
  PERFORM public.itinerary_retire_prepare(_target);
  -- A retry must not erase the original prepared evidence after a partial failure.
  SELECT * INTO _previous FROM public.account_deletion_log
    WHERE target_user = _target AND outcome = 'prepared' ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN _st || jsonb_build_object('outcome','prepared','application_outcome',
      split_part(split_part(_previous.detail, 'application:', 2), ';', 1));
  END IF;
  SELECT lower(email) INTO _email FROM auth.users WHERE id = _target;

  -- Domanda di ammissione
  _app := _st->>'application_status';
  IF _app = 'draft' THEN
    EXECUTE 'DELETE FROM public.membership_applications WHERE user_id = $1 AND status = ''draft'' RETURNING file_path' INTO _draft_file USING _target;
    _app_outcome := 'draft_deleted';
  ELSIF _app IN ('submitted','review') THEN
    EXECUTE 'UPDATE public.membership_applications SET status = ''cancelled'', cancelled_at = now(),
      public_status_message = ''Domanda ritirata: account del portale eliminato'' WHERE user_id = $1 AND status IN (''submitted'',''review'')' USING _target;
    _app_outcome := 'withdrawn';
  ELSIF _app IS NOT NULL THEN
    _app_outcome := 'kept';  -- approved / rejected / cancelled: storico conservato invariato
  END IF;

  -- Dati del portale
  UPDATE public.event_registrations SET user_id = NULL, vehicle_id = NULL, guest_name = 'Account eliminato', guest_email = NULL, answers = '{}'::jsonb
    WHERE user_id = _target OR vehicle_id IN (SELECT id FROM public.vehicles WHERE user_id = _target);
  DELETE FROM public.vehicles WHERE user_id = _target;
  IF to_regclass('public.association_people_order') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.association_people_order WHERE user_id = $1' USING _target;
  END IF;
  IF to_regclass('public.member_public_status') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.member_public_status WHERE user_id = $1' USING _target;  -- proiezione: la Tesoreria resta la fonte
  END IF;
  DELETE FROM public.user_roles WHERE user_id = _target;
  DELETE FROM public.profiles WHERE user_id = _target;

  INSERT INTO public.account_deletion_log (actor, target_user, mode, outcome, detail, email_sha256)
  VALUES (_actor, _target, _mode, 'prepared', 'application:' || _app_outcome || CASE WHEN (_st->>'is_member')::boolean THEN ';member_kept' ELSE '' END,
          CASE WHEN _email IS NOT NULL THEN encode(extensions.digest(_email, 'sha256'), 'hex') END);
  RETURN _st || jsonb_build_object('outcome','prepared','application_outcome',_app_outcome,'draft_file',_draft_file);
END $$;

NOTIFY pgrst, 'reload schema';
commit;
