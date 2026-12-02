-- External EPOCAR: explicit owner decision to use temporary photos without backup.
-- Keep real capacity verification and never invent a backup verification timestamp.
begin;
do $$
declare definition text:=pg_get_functiondef('public.shooting_media_service(text,jsonb)'::regprocedure);
 a text:='quota_bytes=0 or verified_at is null or backup_verified_at is null';
 b text:='not cfg.enabled or cfg.verified_at is null or cfg.backup_verified_at is null';
begin
 if position(a in definition)>0 and position(b in definition)>0 then
  definition:=replace(definition,a,'quota_bytes=0 or verified_at is null');
  definition:=replace(definition,b,'not cfg.enabled or cfg.verified_at is null');
  execute definition;
 elsif position('quota_bytes=0 or verified_at is null)' in definition)=0
 or position('not cfg.enabled or cfg.verified_at is null then' in definition)=0 then
  raise exception 'Unexpected media installation: inspect before changing guards';
 end if;
end $$;
commit;
