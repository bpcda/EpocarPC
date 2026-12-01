-- External EPOCAR project, after shooting-slots.sql and shooting-photos.sql.
begin;
alter table public.shooting_requests
  alter column actor drop not null,
  alter column plate drop not null,
  add column if not exists manual_created_by uuid,
  add column if not exists manual_first_name text,
  add column if not exists manual_last_name text,
  add column if not exists manual_phone text;

alter table public.shooting_requests drop constraint if exists shooting_request_source;
alter table public.shooting_requests add constraint shooting_request_source check (
  (actor is not null and plate is not null and manual_created_by is null
    and manual_first_name is null and manual_last_name is null and manual_phone is null)
  or (actor is null and manual_created_by is not null
    and manual_first_name is not null and length(trim(manual_first_name)) between 1 and 100
    and manual_last_name is not null and length(trim(manual_last_name)) between 1 and 100
    and manual_phone is not null and length(trim(manual_phone)) between 1 and 100
    and email='' and not image_permission and not gallery_permission)
);
create unique index if not exists shooting_manual_retry
  on public.shooting_requests(manual_created_by,retry_key) where actor is null;

alter table public.shooting_messages drop constraint if exists shooting_messages_delivery_state_check;
alter table public.shooting_messages add constraint shooting_messages_delivery_state_check
  check(delivery_state in ('pending','sending','sent','failed','uncertain','superseded','not_required'));
-- Manual contacts are notified by the operator, including moves and rain cancellations.
create or replace function public.shooting_manual_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.shooting_requests where id=new.request_id and actor is null) then
    new.delivery_state := 'not_required';
  end if;
  return new;
end $$;
drop trigger if exists shooting_manual_message on public.shooting_messages;
create trigger shooting_manual_message before insert on public.shooting_messages
  for each row execute function public.shooting_manual_message();
revoke all on function public.shooting_manual_message() from public,anon,authenticated;

create or replace function public.shooting_create_manual(
  p_key uuid,p_slot uuid,p_first_name text,p_last_name text,p_phone text,
  p_kind public.vehicle_type,p_brand text,p_model text,p_plate text,p_notes text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous public.shooting_requests;
  slot public.shooting_slots;
  receipt uuid;
  digest text := encode(sha256(convert_to(jsonb_build_array(p_slot,p_first_name,p_last_name,
    p_phone,p_kind,p_brand,p_model,p_plate,p_notes)::text,'UTF8')),'hex');
begin
  perform public.shooting_require_admin();
  if p_key is null or p_slot is null then raise exception 'invalid_manual_request'; end if;
  -- Same lock as scheduling, capacity changes, slot generation and rain cancellation.
  perform pg_advisory_xact_lock(20261203,20261217);
  select * into previous from public.shooting_requests
    where actor is null and manual_created_by=auth.uid() and retry_key=p_key;
  if found then
    if previous.fingerprint<>digest then raise exception 'retry_conflict'; end if;
    return previous.id;
  end if;
  select * into strict slot from public.shooting_slots where id=p_slot;
  insert into public.shooting_requests(actor,retry_key,fingerprint,day,kind,brand,model,plate,
    notes,email,policy_version,privacy_text,image_text,image_permission,
    manual_created_by,manual_first_name,manual_last_name,manual_phone)
  values(null,p_key,digest,slot.day,p_kind,trim(p_brand),trim(p_model),
    nullif(upper(regexp_replace(trim(p_plate),'[ .-]','','g')),''),
    trim(coalesce(p_notes,'')),'','','','',false,
    auth.uid(),trim(p_first_name),trim(p_last_name),trim(p_phone)) returning id into receipt;
  -- The existing RPC checks evening availability and capacity and logs the operator.
  perform public.shooting_schedule(receipt,0,p_slot);
  return receipt;
end $$;
revoke all on function public.shooting_create_manual(uuid,uuid,text,text,text,public.vehicle_type,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.shooting_create_manual(uuid,uuid,text,text,text,public.vehicle_type,text,text,text,text)
  to authenticated;

create or replace function public.shooting_agenda() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.shooting_require_admin();
 return jsonb_build_object(
 'evenings',coalesce((select jsonb_agg(to_jsonb(e) order by day) from public.shooting_evenings e),'[]'::jsonb),
 'slots',coalesce((select jsonb_agg(to_jsonb(s) order by day,starts) from public.shooting_slots s),'[]'::jsonb),
 'requests',coalesce((select jsonb_agg(to_jsonb(items) order by created_at) from
 (select r.id,r.day,r.assigned_day,r.email,r.kind,r.brand,r.model,r.notes,r.preferred,r.image_permission,r.state,r.slot_id,r.appointment,r.revision,r.created_at,
 coalesce(r.manual_first_name,p.first_name) as first_name,coalesce(r.manual_last_name,p.last_name) as last_name,
 r.actor is null as manual,r.manual_phone as phone,m.delivery_state,m.id as message_id
 from public.shooting_requests r left join public.profiles p on p.user_id=r.actor
 left join public.shooting_messages m on m.request_id=r.id and m.revision=r.revision) items),'[]'::jsonb));
end $$;
revoke all on function public.shooting_agenda() from public,anon,authenticated;
grant execute on function public.shooting_agenda() to authenticated;
commit;
