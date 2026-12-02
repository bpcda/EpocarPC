-- External EPOCAR only, after shooting-manual.sql and gallery-thumbnails-v1.sql.
-- Uploads remain disabled until a capacity/backup preflight is recorded by the media service.
begin;
create table if not exists public.shooting_media_settings(
 id boolean primary key default true check(id), enabled boolean not null default false,
 public_origin text not null default 'https://foto.epocarpc.com' check(public_origin ~ '^https://[a-z0-9.-]+$'),
 quota_bytes bigint not null default 0 check(quota_bytes>=0),
 max_file_bytes bigint not null default 26214400 check(max_file_bytes between 1 and 104857600),
 verified_at timestamptz, backup_verified_at timestamptz
);
insert into public.shooting_media_settings(id) values(true) on conflict do nothing;
create table if not exists public.shooting_media_grants(
 user_id uuid not null references auth.users(id) on delete cascade,
 day date not null references public.shooting_evenings(day),
 primary key(user_id,day)
);
create table if not exists public.shooting_media_batches(
 id uuid primary key, day date not null references public.shooting_evenings(day),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create table if not exists public.shooting_media_files(
 id uuid primary key default gen_random_uuid(), batch_id uuid not null references public.shooting_media_batches(id),
 day date not null references public.shooting_evenings(day), filename text not null check(length(filename) between 1 and 200),
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'), input_bytes bigint not null check(input_bytes>0),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
 state text not null default 'uploading' check(state in ('uploading','processing','ready','error','purging','archived','deleted')),
 source_removed boolean not null default false, upload_id text, revision integer not null default 0, reserved_bytes bigint not null check(reserved_bytes>=0),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 uploaded_at timestamptz, delivered_at timestamptz, expires_at timestamptz not null default now()+interval '720 hours',
 slot_id uuid references public.shooting_slots(id), recipients uuid[] not null default '{}',
 outputs jsonb not null default '{}', width integer, height integer, error_code text,
 lease uuid, lease_until timestamptz,
 gallery_id uuid unique references public.gallery_images(id) on delete set null
);
create unique index if not exists shooting_media_deduplicate on public.shooting_media_files(day,sha256) where state<>'deleted';
create index if not exists shooting_media_day on public.shooting_media_files(day,filename,id);
create table if not exists public.shooting_media_publications(
 id uuid primary key default gen_random_uuid(), photo_id uuid not null references public.shooting_media_files(id),
 revision integer not null, created_by uuid references auth.users(id) on delete set null,
 state text not null default 'preparing' check(state in ('preparing','active','deleting')),
 created_at timestamptz not null default now()
);
create unique index if not exists shooting_media_one_publication on public.shooting_media_publications(photo_id) where state in ('preparing','active');
create table if not exists public.shooting_media_audit(
 id bigint generated always as identity primary key, photo_id uuid, actor uuid,
 action text not null, details jsonb not null default '{}', created_at timestamptz not null default now()
);
create or replace function public.shooting_media_audit_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'immutable_audit'; end $$;
drop trigger if exists shooting_media_audit_lock on public.shooting_media_audit;
create trigger shooting_media_audit_lock before update or delete on public.shooting_media_audit for each row execute function public.shooting_media_audit_immutable();
do $$ declare t text; begin
 foreach t in array array['shooting_media_settings','shooting_media_grants','shooting_media_batches','shooting_media_files','shooting_media_publications','shooting_media_audit'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 end loop;
end $$;

create or replace function public.shooting_media_allowed(p_user uuid,p_day date) returns boolean language sql stable security definer set search_path='' as $$
 select p_user is not null and (public.has_role(p_user,'admin') or public.has_role(p_user,'staff') or exists(
 select 1 from public.shooting_media_grants where user_id=p_user and day=p_day))
$$;
create or replace function public.shooting_media_context() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 return jsonb_build_object('admin',public.has_role(auth.uid(),'admin'),'settings',
 (select jsonb_build_object('enabled',enabled,'origin',public_origin,'quota_bytes',quota_bytes,'max_file_bytes',max_file_bytes,
 'reserved_bytes',(select coalesce(sum(reserved_bytes),0) from public.shooting_media_files where state<>'deleted'))
 from public.shooting_media_settings),
 'days',(select coalesce(jsonb_agg(day order by day desc),'[]') from public.shooting_evenings where public.shooting_media_allowed(auth.uid(),day)));
end $$;
create or replace function public.shooting_media_workspace(p_day date,p_after uuid default null,p_limit integer default 100,p_search text default '',p_filter text default '',p_slot uuid default null,p_recipient uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.shooting_media_allowed(auth.uid(),p_day) then raise exception 'forbidden'; end if;
 return jsonb_build_object(
 'total',(select count(*) from public.shooting_media_files where day=p_day and state not in ('deleted','purging')),
 'files',(select coalesce(jsonb_agg(item order by filename,id),'[]') from (
 select id,batch_id,filename,input_bytes,state,revision,created_at,uploaded_at,delivered_at,expires_at,slot_id,recipients,width,height,error_code,gallery_id
 from public.shooting_media_files where day=p_day and state not in ('deleted','purging') and (p_after is null or (filename,id)>(select c.filename,c.id from public.shooting_media_files c where c.id=p_after and c.day=p_day))
 and (p_search='' or filename ilike '%'||left(p_search,200)||'%')
 and (p_slot is null or slot_id=p_slot) and (p_recipient is null or p_recipient=any(recipients))
 and (p_filter='' or (p_filter='unassigned' and state='ready' and slot_id is null) or (p_filter='assigned' and state='ready' and slot_id is not null and delivered_at is null)
 or (p_filter='delivered' and state='ready' and delivered_at is not null and gallery_id is null) or (p_filter='published' and gallery_id is not null)
 or (p_filter='error' and state='error') or (p_filter='processing' and state in ('processing','uploading')))
 order by filename,id limit greatest(1,least(coalesce(p_limit,100),200))) item),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'starts',starts,'duration_minutes',duration_minutes) order by starts),'[]') from public.shooting_slots where day=p_day),
 'recipients',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'slot_id',r.slot_id,
 'name',coalesce(nullif(concat_ws(' ',coalesce(r.manual_first_name,p.first_name),coalesce(r.manual_last_name,p.last_name)),''),'Partecipante'),
 'brand',r.brand,'model',r.model,'manual',(r.actor is null),'image_permission',r.image_permission,'gallery_permission',r.gallery_permission) order by r.id),'[]')
 from public.shooting_requests r left join public.profiles p on p.user_id=r.actor
 join public.shooting_slots s on s.id=r.slot_id where s.day=p_day and r.state='confirmed'),
 'grants',case when public.has_role(auth.uid(),'admin') then (select coalesce(jsonb_agg(jsonb_build_object('id',g.user_id,'email',u.email)),'[]') from public.shooting_media_grants g join auth.users u on u.id=g.user_id where g.day=p_day) else '[]'::jsonb end);
end $$;
create or replace function public.shooting_media_grant(p_user uuid,p_day date,p_allow boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.shooting_require_admin();
 if p_allow then insert into public.shooting_media_grants values(p_user,p_day) on conflict do nothing;
 else delete from public.shooting_media_grants where user_id=p_user and day=p_day; end if;
 insert into public.shooting_media_audit(actor,action,details) values(auth.uid(),'grant',jsonb_build_object('user',p_user,'day',p_day,'allow',p_allow));
end $$;
create or replace function public.shooting_media_assign(p_id uuid,p_revision integer,p_slot uuid,p_requests uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare f public.shooting_media_files; ids uuid[];
begin
 select * into strict f from public.shooting_media_files where id=p_id for update;
 if not public.shooting_media_allowed(auth.uid(),f.day) then raise exception 'forbidden'; end if;
 select coalesce(array_agg(distinct v order by v),'{}') into ids from unnest(p_requests) v where v is not null;
 if f.state<>'ready' or f.expires_at<=now() then raise exception 'not_ready'; end if;
 if f.delivered_at is not null and public.has_role(auth.uid(),'admin') is not true then raise exception 'admin_required'; end if;
 if f.slot_id is not distinct from p_slot and f.recipients=ids then return; end if;
 if f.revision<>p_revision then raise exception 'revision_conflict'; end if;
 if f.gallery_id is not null then raise exception 'withdraw_first'; end if;
 if cardinality(ids)=0 and (p_slot is not null or f.delivered_at is not null) then raise exception 'invalid_recipients'; end if;
 if cardinality(ids)>0 and (p_slot is null or not exists(select 1 from public.shooting_slots where id=p_slot and day=f.day)
 or cardinality(ids)<>(select count(*) from public.shooting_requests where id=any(ids) and slot_id=p_slot and state='confirmed' and actor is not null))
 then raise exception 'invalid_recipients'; end if;
 update public.shooting_media_files set slot_id=p_slot,recipients=ids,revision=revision+1 where id=p_id;
 insert into public.shooting_media_audit(photo_id,actor,action,details) values(p_id,auth.uid(),'assign',jsonb_build_object('before',f.recipients,'after',ids));
end $$;
create or replace function public.shooting_media_deliver(p_id uuid,p_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare f public.shooting_media_files;
begin
 select * into strict f from public.shooting_media_files where id=p_id for update;
 if not public.shooting_media_allowed(auth.uid(),f.day) then raise exception 'forbidden'; end if;
 if f.state<>'ready' or f.expires_at<=now() then raise exception 'not_ready'; end if;
 if f.delivered_at is not null then return; end if;
 if f.revision<>p_revision then raise exception 'revision_conflict'; end if;
 if cardinality(f.recipients)=0 or cardinality(f.recipients)<>(select count(*) from public.shooting_requests r where r.id=any(f.recipients) and r.slot_id=f.slot_id and r.state='confirmed' and r.actor is not null)
 then raise exception 'invalid_recipients'; end if;
 update public.shooting_media_files set delivered_at=now(),expires_at=now()+interval '720 hours',revision=revision+1 where id=p_id;
 insert into public.shooting_media_audit(photo_id,actor,action) values(p_id,auth.uid(),'deliver');
end $$;
create or replace function public.my_shooting_media(p_after uuid default null) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(item order by id),'[]') from (
 select f.id,f.day,f.filename,f.expires_at from public.shooting_media_files f where f.state='ready' and f.delivered_at is not null and f.expires_at>now()
 and (p_after is null or f.id>p_after) and exists(select 1 from public.shooting_requests r where r.id=any(f.recipients) and r.actor=auth.uid())
 order by f.id limit 100) item
$$;
create or replace function public.shooting_media_access(p_id uuid,p_variant text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare f public.shooting_media_files;
begin
 select * into strict f from public.shooting_media_files where id=p_id;
 if f.state<>'ready' or f.expires_at<=now() or p_variant not in ('full','preview','thumb') then raise exception 'not_available'; end if;
 if not public.shooting_media_allowed(auth.uid(),f.day) and not (f.delivered_at is not null and exists(
 select 1 from public.shooting_requests where id=any(f.recipients) and actor=auth.uid())) then raise exception 'forbidden'; end if;
 return jsonb_build_object('id',f.id,'key',f.outputs->p_variant->>'key','filename',f.filename,'expires_at',f.expires_at);
end $$;
create or replace function public.shooting_media_publication_begin(p_id uuid,p_verified boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare f public.shooting_media_files; result uuid;
begin
 perform public.shooting_require_admin();
 select * into strict f from public.shooting_media_files where id=p_id for update;
 if f.gallery_id is not null then return f.gallery_id; end if;
 if p_verified is not true or f.state<>'ready' or f.expires_at<=now() or f.delivered_at is null or cardinality(f.recipients)=0
  or cardinality(f.recipients)<>(select count(*) from public.shooting_requests r where r.id=any(f.recipients) and r.slot_id=f.slot_id and r.state='confirmed' and r.actor is not null)
 or not coalesce((select bool_and(gallery_permission) from public.shooting_requests where id=any(f.recipients)),false) then raise exception 'publication_denied'; end if;
 select id into result from public.shooting_media_publications where photo_id=p_id and state='preparing' and revision=f.revision;
 if result is not null then return result; end if;
 update public.shooting_media_publications set state='deleting' where photo_id=p_id and state='preparing';
 insert into public.shooting_media_publications(photo_id,revision,created_by) values(p_id,f.revision,auth.uid()) returning id into result;
 return result;
end $$;
create or replace function public.shooting_media_withdraw(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare f public.shooting_media_files;
begin
 perform public.shooting_require_admin();
 select * into strict f from public.shooting_media_files where id=p_id for update;
 delete from public.gallery_images where id=f.gallery_id;
 update public.shooting_media_publications set state='deleting' where photo_id=p_id;
 update public.shooting_media_files set gallery_id=null,revision=revision+1 where id=p_id;
 insert into public.shooting_media_audit(photo_id,actor,action) values(p_id,auth.uid(),'withdraw');
end $$;

create or replace function public.shooting_media_plate(p_request uuid) returns text language plpgsql security definer set search_path='' as $$
declare result text; target_day date;
begin
 select s.day,r.plate into target_day,result from public.shooting_requests r join public.shooting_slots s on s.id=r.slot_id
 where r.id=p_request and r.state='confirmed' and r.actor is not null;
 if target_day is null or not public.shooting_media_allowed(auth.uid(),target_day) then raise exception 'forbidden'; end if;
 insert into public.shooting_media_audit(actor,action,details) values(auth.uid(),'plate_read',jsonb_build_object('request',p_request));
 return result;
end $$;
revoke all on function public.shooting_media_plate(uuid) from public,anon,authenticated;
grant execute on function public.shooting_media_plate(uuid) to authenticated;

create or replace function public.shooting_media_find_user(p_email text) returns uuid language plpgsql stable security definer set search_path='' as $$
declare result uuid;
begin
 perform public.shooting_require_admin();
 select id into result from auth.users where lower(email)=lower(trim(p_email)) and email_confirmed_at is not null;
 if result is null then raise exception 'verified_user_required'; end if;
 return result;
end $$;
revoke all on function public.shooting_media_find_user(text) from public,anon,authenticated;
grant execute on function public.shooting_media_find_user(text) to authenticated;

-- The only service entry point. p_actor is obtained by the server from Auth, never from request JSON.
create or replace function public.shooting_media_service(p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.shooting_media_files; cfg public.shooting_media_settings; pub public.shooting_media_publications;
 actor uuid := (p_data->>'actor')::uuid; photo uuid := (p_data->>'id')::uuid; result jsonb; n bigint; token uuid;
begin
 if p_action='usage' then return jsonb_build_object('reserved_bytes',(select coalesce(sum(reserved_bytes),0) from public.shooting_media_files where state<>'deleted')); end if;
 if p_action='configure' then
  update public.shooting_media_settings set enabled=coalesce((p_data->>'enabled')::boolean,false),
  quota_bytes=(p_data->>'quota_bytes')::bigint,max_file_bytes=(p_data->>'max_file_bytes')::bigint,
  public_origin=p_data->>'origin',verified_at=(p_data->>'verified_at')::timestamptz,backup_verified_at=(p_data->>'backup_verified_at')::timestamptz;
  if exists(select 1 from public.shooting_media_settings where enabled and (quota_bytes=0 or verified_at is null or backup_verified_at is null))
  then raise exception 'preflight_required'; end if;
  return 'true';
 end if;
 if p_action='reserve' then
  if not public.shooting_media_allowed(actor,(p_data->>'day')::date) then raise exception 'forbidden'; end if;
  select * into strict cfg from public.shooting_media_settings where id for update;
  if not cfg.enabled or cfg.verified_at is null or cfg.backup_verified_at is null then raise exception 'uploads_disabled'; end if;
  if (p_data->>'bytes')::bigint not between 1 and cfg.max_file_bytes or length(p_data->>'filename') not between 1 and 200
   or p_data->>'filename' ~ '[/\\[:cntrl:]]' then raise exception 'invalid_file'; end if;
  select * into f from public.shooting_media_files where day=(p_data->>'day')::date and sha256=p_data->>'sha256' and state<>'deleted' for update;
  if found then
   if f.state='error' then update public.shooting_media_files set state='uploading',upload_id=null,uploaded_at=null,source_removed=false,error_code=null,revision=revision+1 where id=f.id returning * into f; end if;
   return to_jsonb(f);
  end if;
  n:=(p_data->>'bytes')::bigint*4+8388608;
  if n+(select coalesce(sum(reserved_bytes),0) from public.shooting_media_files where state in ('uploading','processing','error','purging'))>coalesce((p_data->>'free_bytes')::bigint-(p_data->>'min_free_bytes')::bigint,0) then raise exception 'quota_exceeded'; end if;
  if n+(select coalesce(sum(reserved_bytes),0) from public.shooting_media_files where state<>'deleted')>cfg.quota_bytes then raise exception 'quota_exceeded'; end if;
  insert into public.shooting_media_batches(id,day,created_by) values((p_data->>'batch')::uuid,(p_data->>'day')::date,actor) on conflict do nothing;
  if not exists(select 1 from public.shooting_media_batches where id=(p_data->>'batch')::uuid and day=(p_data->>'day')::date)
   then raise exception 'invalid_batch'; end if;
  insert into public.shooting_media_files(batch_id,day,filename,sha256,input_bytes,mime,reserved_bytes,created_by)
   values((p_data->>'batch')::uuid,(p_data->>'day')::date,p_data->>'filename',p_data->>'sha256',(p_data->>'bytes')::bigint,p_data->>'mime',n,actor) returning * into f;
  insert into public.shooting_media_audit(photo_id,actor,action) values(f.id,actor,'reserve');
  return to_jsonb(f);
 end if;
 if p_action in ('session','uploaded','upload_status') then
  select * into strict f from public.shooting_media_files where id=photo for update;
  if not public.shooting_media_allowed(actor,f.day) then raise exception 'forbidden'; end if;
  if f.expires_at<=now() then raise exception 'expired'; end if;
  if p_action='upload_status' then return to_jsonb(f); end if;
  if p_action='session' then
   if not (select enabled from public.shooting_media_settings) then raise exception 'uploads_disabled'; end if;
   if f.state<>'uploading' then raise exception 'not_uploading'; end if;
   if f.upload_id is null or f.upload_id=p_data->>'previous_upload_id' then update public.shooting_media_files set upload_id=p_data->>'upload_id' where id=photo returning * into f; end if;
  else
   if f.state='uploading' then update public.shooting_media_files set state='processing',uploaded_at=now(),error_code=null where id=photo returning * into f; end if;
  end if;
  return to_jsonb(f);
 end if;
 if p_action='claim' then
  select * into f from public.shooting_media_files where state='processing' and expires_at>now() and (lease_until is null or lease_until<now()) order by uploaded_at for update skip locked limit 1;
  if not found then return 'null'; end if;
  token:=gen_random_uuid();
  update public.shooting_media_files set lease=token,lease_until=now()+interval '15 minutes' where id=f.id returning * into f;
  return to_jsonb(f);
 end if;
 if p_action='resize_reservation' then
  select * into strict cfg from public.shooting_media_settings where id for update;
  select * into strict f from public.shooting_media_files where id=photo for update;
  if f.state<>'processing' or f.lease is distinct from (p_data->>'lease')::uuid or f.lease_until<=now() then raise exception 'lease_lost'; end if;
  n:=(p_data->>'bytes')::bigint;
  if n<f.reserved_bytes then return 'true'; end if;
  if n-f.reserved_bytes+(select coalesce(sum(reserved_bytes),0) from public.shooting_media_files where state<>'deleted')>cfg.quota_bytes then raise exception 'quota_exceeded'; end if;
  update public.shooting_media_files set reserved_bytes=n where id=photo;
  return 'true';
 end if;
 if p_action in ('processed','failed') then
  select * into strict f from public.shooting_media_files where id=photo for update;
  if f.state<>'processing' or f.lease is distinct from (p_data->>'lease')::uuid or f.lease_until<=now() then raise exception 'lease_lost'; end if;
  if p_action='failed' then
   update public.shooting_media_files set state='error',error_code=case when p_data->>'error_code' in ('quota_exceeded','hash_mismatch','invalid_image') then p_data->>'error_code' else 'processing_failed' end,lease=null,lease_until=null where id=photo;
  else
   n:=(p_data->>'bytes')::bigint+f.input_bytes+8388608;
   if n>f.reserved_bytes then raise exception 'reservation_exceeded'; end if;
   update public.shooting_media_files set state='ready',outputs=p_data->'outputs',width=(p_data->>'width')::integer,height=(p_data->>'height')::integer,
    reserved_bytes=n,revision=revision+1,lease=null,lease_until=null where id=photo;
  end if;
  insert into public.shooting_media_audit(photo_id,action) values(photo,p_action);
  return 'true';
 end if;
 if p_action='publication' then
  select * into strict pub from public.shooting_media_publications where id=photo;
  select * into strict f from public.shooting_media_files where id=pub.photo_id for update;
  select * into strict pub from public.shooting_media_publications where id=photo for update;
  if pub.state='active' and f.gallery_id=pub.id then return to_jsonb(pub); end if;
  if pub.state<>'preparing' or f.revision<>pub.revision or f.state<>'ready' or f.expires_at<=now()
   or public.has_role(pub.created_by,'admin') is not true
    or cardinality(f.recipients)<>(select count(*) from public.shooting_requests r where r.id=any(f.recipients) and r.slot_id=f.slot_id and r.state='confirmed' and r.actor is not null)
 or not coalesce((select bool_and(gallery_permission) from public.shooting_requests where id=any(f.recipients)),false)
   then raise exception 'publication_denied'; end if;
  select * into cfg from public.shooting_media_settings;
  insert into public.gallery_images(id,image_url,thumbnail_url,alt_text,uploaded_by)
   values(pub.id,cfg.public_origin||'/public/'||pub.id||'/full',cfg.public_origin||'/public/'||pub.id||'/thumb','Natale su Ruote · '||to_char(f.day,'DD/MM/YYYY'),pub.created_by);
  update public.shooting_media_publications set state='active' where id=pub.id;
  update public.shooting_media_files set gallery_id=pub.id,revision=revision+1 where id=f.id;
  insert into public.shooting_media_audit(photo_id,actor,action) values(f.id,pub.created_by,'publish');
  return to_jsonb(pub);
 end if;
 if p_action='public' then
  select * into pub from public.shooting_media_publications where id=photo and state='active';
  if pub.id is null or not exists(select 1 from public.gallery_images where id=pub.id) then return 'null'; end if;
  return jsonb_build_object('key','public/'||pub.id||case when p_data->>'variant'='thumb' then '/thumb.webp' else '/full.jpg' end);
 end if;
 if p_action='source_purged' then
  update public.shooting_media_files set source_removed=true,reserved_bytes=greatest(8388608,reserved_bytes-input_bytes) where id=photo and state='ready' and not source_removed;
  return 'true';
 end if;
 if p_action='cleanup' then
  update public.shooting_media_publications set state='deleting' where (state='preparing' and created_at<now()-interval '1 hour')
   or (state='active' and not exists(select 1 from public.gallery_images g where g.id=shooting_media_publications.id));
  update public.shooting_media_files set state='purging',lease=null,lease_until=null where (expires_at<=now() or (state in ('uploading','error') and created_at<now()-interval '24 hours')) and state not in ('deleted','purging') and (lease_until is null or lease_until<now());
  return jsonb_build_object('sources',(select coalesce(jsonb_agg(x),'[]') from (select id from public.shooting_media_files where state='ready' and not source_removed and uploaded_at<now()-interval '1 hour' limit 100) x),
   'files',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select id,upload_id,gallery_id,lease_until from public.shooting_media_files where state='purging' order by id limit 50) x),
   'publications',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select id from public.shooting_media_publications where state='deleting' order by id limit 50) x));
 end if;
 if p_action='purged' then
  update public.shooting_media_files set state=case when gallery_id is null then 'deleted' else 'archived' end,outputs='{}',reserved_bytes=case when exists(select 1 from public.shooting_media_publications where photo_id=photo) then 8388608 else 0 end,
   filename='Foto eliminata',recipients='{}',upload_id=null where id=photo and state='purging';
  return 'true';
 end if;
 if p_action='publication_deleted' then
  delete from public.shooting_media_publications where id=photo and state='deleting';
  update public.shooting_media_files set reserved_bytes=0 where state='deleted' and gallery_id is null
   and not exists(select 1 from public.shooting_media_publications where photo_id=shooting_media_files.id);
  return 'true';
 end if;
 raise exception 'unknown_action';
end $$;

-- Add the dedicated media origin without admitting signed/private URLs.
alter table public.gallery_images add column if not exists thumbnail_url text;
alter table public.gallery_images drop constraint if exists gallery_thumbnail_public;
alter table public.gallery_images add constraint gallery_thumbnail_public check(thumbnail_url is null or (
 length(thumbnail_url)<=2048 and (thumbnail_url ~ '^https://[^/?#]+/storage/v1/object/public/gallery/[^?#]+$'
 or thumbnail_url ~ '^https://foto\.epocarpc\.com/public/[0-9a-f-]{36}/thumb$')));
-- No automatic migration or change to the legacy photo RPCs, bucket or cleanup.
revoke all on function public.shooting_media_allowed(uuid,date),public.shooting_media_context(),public.shooting_media_workspace(date,uuid,integer,text,text,uuid,uuid),
 public.shooting_media_grant(uuid,date,boolean),public.shooting_media_assign(uuid,integer,uuid,uuid[]),
 public.shooting_media_deliver(uuid,integer),public.my_shooting_media(uuid),public.shooting_media_access(uuid,text),
 public.shooting_media_publication_begin(uuid,boolean),public.shooting_media_withdraw(uuid),public.shooting_media_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.shooting_media_context(),public.shooting_media_workspace(date,uuid,integer,text,text,uuid,uuid),public.shooting_media_grant(uuid,date,boolean),
 public.shooting_media_assign(uuid,integer,uuid,uuid[]),public.shooting_media_deliver(uuid,integer),public.my_shooting_media(uuid),
 public.shooting_media_access(uuid,text),public.shooting_media_publication_begin(uuid,boolean),public.shooting_media_withdraw(uuid) to authenticated;
grant execute on function public.shooting_media_service(text,jsonb) to service_role;
commit;
