-- External EPOCAR, after shooting-media-v3.sql.
begin;
do $migration$
declare
 definition text:=pg_get_functiondef('public.shooting_media_service(text,jsonb)'::regprocedure);
 old_fragment text:='where state=''purging'' order by id limit 50';
 new_fragment text:='where state=''purging'' and (lease_until is null or lease_until<=now()) order by id limit 50';
begin
 if position(old_fragment in definition)>0 then
  execute replace(definition,old_fragment,new_fragment);
 elsif position(new_fragment in definition)=0 then
  raise exception 'Unexpected media installation';
 end if;
end $migration$;
create or replace function public.shooting_media_delete(p_id uuid,p_revision integer)
returns void language plpgsql security definer set search_path='' as $$
declare f public.shooting_media_files; actor uuid:=auth.uid();
begin
 select * into strict f from public.shooting_media_files where id=p_id for update;
 if not public.shooting_media_allowed(actor,f.day) then raise exception 'forbidden'; end if;
 if f.delivered_at is not null and public.has_role(actor,'admin') is not true then raise exception 'admin_required'; end if;
 if f.state in ('purging','deleted') then return; end if;
 if f.revision<>p_revision then raise exception 'revision_conflict'; end if;
 if f.gallery_id is not null or exists(select 1 from public.shooting_media_publications where photo_id=p_id) then raise exception 'withdraw_first'; end if;
 if f.lease_until>now() then raise exception 'retry_later'; end if;
 -- Revoke reads now; allow existing signed upload URLs to expire before disk cleanup.
 update public.shooting_media_files set state='purging',expires_at=least(expires_at,now()),
  lease=null,lease_until=now()+interval '1 hour',revision=revision+1 where id=p_id;
 insert into public.shooting_media_audit(photo_id,actor,action) values(p_id,actor,'delete');
end $$;
revoke all on function public.shooting_media_delete(uuid,integer) from public,anon;
grant execute on function public.shooting_media_delete(uuid,integer) to authenticated;
commit;
