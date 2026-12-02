-- External EPOCAR, after shooting-media-v2.sql.
-- Keep Supabase safe-update protections enabled; target the singleton explicitly.
begin;
do $migration$
declare
 definition text := pg_get_functiondef('public.shooting_media_service(text,jsonb)'::regprocedure);
 old_fragment text := 'backup_verified_at=(p_data->>''backup_verified_at'')::timestamptz;';
 new_fragment text := 'backup_verified_at=(p_data->>''backup_verified_at'')::timestamptz where id = true;';
begin
 if position(old_fragment in definition) > 0 then
  execute replace(definition, old_fragment, new_fragment);
 elsif position(new_fragment in definition) = 0 then
  raise exception 'Unexpected media installation: inspect before changing configuration';
 end if;
end $migration$;
commit;

