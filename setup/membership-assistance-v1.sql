-- External EPOCAR only, after membership-application-v9.sql and membership-sync-v6.sql.
-- No deployment or migration is performed by this file's presence.
begin;
-- Personal fields allow 60+60 characters, while the old derived full_name was limited to 100.
alter table public.membership_applications drop constraint if exists membership_applications_full_name_check;
alter table public.membership_applications drop constraint if exists membership_application_full_name_length;
alter table public.membership_applications add constraint membership_application_full_name_length check(char_length(btrim(full_name)) between 2 and 121);
alter table public.membership_applications
 add column if not exists assistance_revision bigint not null default 0,
 add column if not exists submission_method text not null default 'self' check(submission_method in ('self','assisted')),
 add column if not exists assisted_at timestamptz;
create table if not exists public.membership_assistance_events(
 id uuid primary key,
 application_id uuid not null,
 applicant_id uuid not null,
 actor uuid not null,
 action text not null check(action in ('corrected','submitted')),
 reason text not null default '' check(length(reason)<=1000),
 evidence_path text,
 evidence_filename text check(length(evidence_filename)<=255),
 documented_declarations text[] not null default '{}',
 before_data jsonb not null,
 after_data jsonb not null,
 request_digest text not null,
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists membership_assistance_events_app on public.membership_assistance_events(application_id,created_at);
alter table public.membership_assistance_events enable row level security;
revoke all on public.membership_assistance_events from public,anon,authenticated;
create or replace function public.membership_assistance_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'immutable_assistance_history'; end $$;
drop trigger if exists membership_assistance_immutable on public.membership_assistance_events;
create trigger membership_assistance_immutable before update or delete on public.membership_assistance_events for each row execute function public.membership_assistance_immutable();

-- Revision covers writes by older applicant clients too.
create or replace function public.membership_assistance_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.assistance_revision:=0;
  if new.submission_method<>'self' or new.assisted_at is not null then raise exception 'reserved_assistance_fields'; end if;
 else
  new.assistance_revision:=old.assistance_revision+1;
  if (new.submission_method is distinct from old.submission_method or new.assisted_at is distinct from old.assisted_at)
    and not exists(select 1 from public.membership_assistance_events e where e.application_id=new.id and e.action='submitted'
      and e.actor=auth.uid() and e.after_data->>'assistance_revision'=new.assistance_revision::text
      and e.after_data->>'assisted_at'=to_jsonb(new)->>'assisted_at')
  then raise exception 'reserved_assistance_fields'; end if;
 end if;
 return new;
end $$;
-- Runs after the existing guard, before submit_check.
drop trigger if exists membership_applications_revision on public.membership_applications;
create trigger membership_applications_revision before insert or update on public.membership_applications for each row execute function public.membership_assistance_guard();

-- Other non-admin dashboard roles retain submitted history, not another user's draft.
drop policy if exists membership_drafts_private on public.membership_applications;
create policy membership_drafts_private on public.membership_applications as restrictive for select to authenticated
 using(status<>'draft' or user_id=auth.uid() or public.has_role(auth.uid(),'admin'));

create or replace function public.membership_assistance_admin() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.has_role(auth.uid(),'admin'),false) then raise exception 'admin_required'; end if;
end $$;
create or replace function public.membership_assistance_list(_page integer default 0,_status text default '',_search text default '') returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.membership_assistance_admin();
 if _page is null or _page<0 then raise exception 'invalid_request'; end if;
 return (with filtered as (select * from public.membership_applications where (_status='' or status=_status)
  and (_search='' or position(lower(_search) in lower(full_name||' '||email))>0)),
 page as (select * from filtered order by created_at desc,id offset _page::bigint*20 limit 20)
 select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]')));
end $$;
create or replace function public.membership_assistance_detail(_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.membership_assistance_admin();
 return (select to_jsonb(a) from public.membership_applications a where id=_id);
end $$;
create or replace function public.membership_assistance_history(_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not (coalesce(public.has_role(auth.uid(),'admin'),false)
  or exists(select 1 from public.membership_applications where id=_id and user_id=auth.uid())) then raise exception 'forbidden'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'action',action,'reason',reason,'created_at',created_at,
  'evidence_path',evidence_path,'evidence_filename',evidence_filename,'documented_declarations',documented_declarations)
  order by created_at) from public.membership_assistance_events where application_id=_id),'[]');
end $$;

create or replace function public.membership_assistance_save(_id uuid,_revision bigint,_data jsonb,_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.membership_applications; n public.membership_applications; prior public.membership_assistance_events;
 digest text:=md5(_id::text||_data::text);
begin
 perform public.membership_assistance_admin();
 if _request is null or _revision is null or jsonb_typeof(_data) is distinct from 'object' then raise exception 'invalid_request'; end if;
 perform pg_advisory_xact_lock(hashtextextended('membership-assistance:'||_request::text,0));
 select * into prior from public.membership_assistance_events where id=_request;
 if found then
  if prior.actor<>auth.uid() or prior.action<>'corrected' or prior.request_digest<>digest then raise exception 'request_conflict'; end if;
  return (select to_jsonb(x) from public.membership_applications x where id=_id);
 end if;
 select * into strict a from public.membership_applications where id=_id for update;
 if a.status<>'draft' then raise exception 'draft_required'; end if;
 if a.assistance_revision<>_revision then raise exception 'stale_revision'; end if;
 if a.application_kind<>'electronic' then raise exception 'electronic_required'; end if;
 if exists(select 1 from jsonb_each(_data) where jsonb_typeof(value) not in ('string','null')) then raise exception 'invalid_request'; end if;
 if exists(select 1 from jsonb_object_keys(_data) k where k not in ('first_name','last_name','birth_date','birth_place','tax_code','email','phone','address','postal_code','city','province','requested_category','motivation','applicant_notes')) then raise exception 'reserved_fields'; end if;
 n:=jsonb_populate_record(a,_data);
 update public.membership_applications set
 first_name=n.first_name,last_name=n.last_name,birth_date=n.birth_date,birth_place=n.birth_place,tax_code=n.tax_code,
 email=n.email,phone=n.phone,address=n.address,postal_code=n.postal_code,city=n.city,province=n.province,
 requested_category=n.requested_category,motivation=n.motivation,applicant_notes=n.applicant_notes,
 full_name=case when length(btrim(coalesce(n.first_name,'')||' '||coalesce(n.last_name,'')))<2 then 'Bozza' else btrim(coalesce(n.first_name,'')||' '||coalesce(n.last_name,'')) end
 where id=_id returning * into n;
 insert into public.membership_assistance_events(id,application_id,applicant_id,actor,action,before_data,after_data,request_digest)
 values(_request,_id,a.user_id,auth.uid(),'corrected',to_jsonb(a),to_jsonb(n),digest);
 return to_jsonb(n);
end $$;

create or replace function public.membership_assistance_submit(_id uuid,_revision bigint,_request uuid,_reason text,
 _path text default null,_filename text default null,_declarations text[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.membership_applications; n public.membership_applications; prior public.membership_assistance_events;
 required text[]:=array['statute_accepted_at','regulation_accepted_at','admission_requested_at','rules_commitment_at','privacy_accepted_at'];
 digest text:=md5(jsonb_build_array(_id,_reason,_path,_filename,_declarations)::text); k text;
begin
 perform public.membership_assistance_admin();
 if _request is null or _revision is null or length(btrim(coalesce(_reason,''))) not between 1 and 1000
  or _declarations is null or array_position(_declarations,null) is not null or not (_declarations <@ required) then raise exception 'invalid_request'; end if;
 perform pg_advisory_xact_lock(hashtextextended('membership-assistance:'||_request::text,0));
 select * into prior from public.membership_assistance_events where id=_request;
 if found then
  if prior.actor<>auth.uid() or prior.action<>'submitted' or prior.request_digest<>digest then raise exception 'request_conflict'; end if;
  return (select to_jsonb(x) from public.membership_applications x where id=_id);
 end if;
 select * into strict a from public.membership_applications where id=_id for update;
 if a.status<>'draft' or a.application_kind<>'electronic' then raise exception 'draft_required'; end if;
 if a.assistance_revision<>_revision then raise exception 'stale_revision'; end if;
 if _path is not null and (split_part(_path,'/',1)<>auth.uid()::text or split_part(_path,'/',2)<>_id::text
  or nullif(btrim(_filename),'') is null or not exists(select 1 from storage.objects where bucket_id='membership-assistance' and name=_path)) then raise exception 'evidence_required'; end if;
 foreach k in array required loop
  if to_jsonb(a)->>k is null and (_path is null or not k=any(_declarations)) then raise exception 'declarations_required'; end if;
 end loop;
 n:=a; n.status:='submitted'; n.submission_method:='assisted'; n.assisted_at:=clock_timestamp();
 n.assistance_revision:=a.assistance_revision+1; n.submitted_at:=n.assisted_at; n.updated_at:=now();
 insert into public.membership_assistance_events(id,application_id,applicant_id,actor,action,reason,evidence_path,evidence_filename,
 documented_declarations,before_data,after_data,request_digest)
 values(_request,_id,a.user_id,auth.uid(),'submitted',btrim(_reason),_path,_filename,_declarations,to_jsonb(a),to_jsonb(n),digest);
 update public.membership_applications set status='submitted',submission_method='assisted',assisted_at=n.assisted_at,submitted_at=n.submitted_at where id=_id returning * into n;
 return to_jsonb(n);
end $$;

-- Existing self-submission checks plus separately recorded documentary evidence.
create or replace function public.membership_applications_submit_check() returns trigger language plpgsql set search_path='' as $$
declare k text; evidence public.membership_assistance_events;
begin
 if new.status='submitted' and (tg_op='INSERT' or old.status='draft') then
  if new.submission_method='assisted' then
   select * into evidence from public.membership_assistance_events e where e.application_id=new.id and e.action='submitted'
    and e.actor=auth.uid() and e.after_data->>'assistance_revision'=new.assistance_revision::text
    and e.after_data->>'assisted_at'=to_jsonb(new)->>'assisted_at';
   if not found then raise exception 'assistance_evidence_required'; end if;
  end if;
  if new.submission_method='assisted' then new.submitted_at:=new.assisted_at;
  elsif coalesce(auth.role(),'')<>'service_role' then new.submitted_at:=clock_timestamp(); end if;
  if new.application_kind='electronic' then
   if nullif(btrim(new.first_name),'') is null or nullif(btrim(new.last_name),'') is null or new.birth_date is null
    or nullif(btrim(new.birth_place),'') is null or new.tax_code is null or new.phone is null
    or nullif(btrim(new.address),'') is null or new.postal_code is null or nullif(btrim(new.city),'') is null
    or new.province is null or new.requested_category is null or new.declarations_version is null
    or new.tax_code !~ '^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$'
   then raise exception 'application_incomplete'; end if;
   foreach k in array array['statute_accepted_at','regulation_accepted_at','admission_requested_at','rules_commitment_at','privacy_accepted_at'] loop
    if to_jsonb(new)->>k is null and (new.submission_method<>'assisted' or evidence.evidence_path is null or not k=any(evidence.documented_declarations))
     then raise exception 'declarations_required'; end if;
   end loop;
  end if;
 end if;
 return new;
end $$;

-- Storage is independent of old upload paths and never public.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('membership-assistance','membership-assistance',false,10485760,array['application/pdf','image/jpeg','image/png']) on conflict(id) do nothing;
do $$ begin
 if not exists(select 1 from storage.buckets where id='membership-assistance' and not public and file_size_limit=10485760
  and allowed_mime_types=array['application/pdf','image/jpeg','image/png']) then raise exception 'private_assistance_bucket_required'; end if;
end $$;
create or replace function public.membership_assistance_file_readable(_path text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.has_role(auth.uid(),'admin'),false) or exists(select 1 from public.membership_assistance_events
 where evidence_path=_path and applicant_id=auth.uid())
$$;
create or replace function public.membership_assistance_upload_allowed(_path text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.has_role(auth.uid(),'admin'),false) and split_part(_path,'/',1)=auth.uid()::text
 and _path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$'
 and exists(select 1 from public.membership_applications a where a.id::text=split_part(_path,'/',2) and status='draft')
$$;
drop policy if exists membership_assistance_read on storage.objects;
create policy membership_assistance_read on storage.objects for select to authenticated using(bucket_id='membership-assistance' and public.membership_assistance_file_readable(name));
drop policy if exists membership_assistance_read_guard on storage.objects;
create policy membership_assistance_read_guard on storage.objects as restrictive for select to public using(bucket_id<>'membership-assistance' or public.membership_assistance_file_readable(name));
drop policy if exists membership_assistance_upload on storage.objects;
create policy membership_assistance_upload on storage.objects for insert to authenticated with check(bucket_id='membership-assistance' and public.membership_assistance_upload_allowed(name));
drop policy if exists membership_assistance_upload_guard on storage.objects;
create policy membership_assistance_upload_guard on storage.objects as restrictive for insert to public with check(bucket_id<>'membership-assistance' or public.membership_assistance_upload_allowed(name));
drop policy if exists membership_assistance_no_mutation on storage.objects;
create policy membership_assistance_no_mutation on storage.objects as restrictive for update to public using(bucket_id<>'membership-assistance') with check(bucket_id<>'membership-assistance');
drop policy if exists membership_assistance_no_delete on storage.objects;
create policy membership_assistance_no_delete on storage.objects as restrictive for delete to public using(bucket_id<>'membership-assistance');

-- Restrictive guard also protects draft attachments from existing broad staff read policies.
create or replace function public.membership_draft_file_readable(_path text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.has_role(auth.uid(),'admin'),false) or (auth.uid() is not null and split_part(_path,'/',1)=auth.uid()::text)
 or (auth.uid() is not null and exists(select 1 from public.membership_applications where file_path=_path and status<>'draft')
   and (coalesce(public.has_role(auth.uid(),'staff'),false) or public.can_manage_admissions(auth.uid())))
$$;
drop policy if exists membership_draft_files_private on storage.objects;
create policy membership_draft_files_private on storage.objects as restrictive for select to public
 using(bucket_id<>'membership-submissions' or public.membership_draft_file_readable(name));
-- Additive, service-only metadata for treasury-sync, without changing pending's signature.
create or replace function public.membership_assistance_pending(_ids uuid[]) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('application_id',e.application_id,'submitted_at',e.created_at,
 'reason',e.reason,'evidence_path',e.evidence_path,'evidence_filename',e.evidence_filename,
 'documented_declarations',e.documented_declarations)),'[]')
 from public.membership_assistance_events e join public.membership_applications a on a.id=e.application_id
 where e.application_id=any(_ids) and e.action='submitted' and a.status in ('submitted','review')
$$;
do $$ declare p record; begin
 for p in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace and proname in
 ('membership_assistance_immutable','membership_assistance_guard','membership_assistance_admin','membership_assistance_detail',
 'membership_assistance_list','membership_assistance_history','membership_assistance_save','membership_assistance_submit','membership_assistance_file_readable',
 'membership_assistance_upload_allowed','membership_assistance_pending','membership_draft_file_readable') loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',p.signature);
 end loop;
end $$;
grant execute on function public.membership_assistance_list(integer,text,text),public.membership_assistance_detail(uuid),public.membership_assistance_history(uuid),
 public.membership_assistance_save(uuid,bigint,jsonb,uuid),public.membership_assistance_submit(uuid,bigint,uuid,text,text,text,text[]),
 public.membership_assistance_file_readable(text),public.membership_assistance_upload_allowed(text) to authenticated;
grant execute on function public.membership_assistance_pending(uuid[]) to service_role;
grant execute on function public.membership_assistance_file_readable(text),public.membership_draft_file_readable(text) to anon;
grant execute on function public.membership_draft_file_readable(text) to authenticated;
NOTIFY pgrst,'reload schema';
commit;
