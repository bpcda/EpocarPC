-- External EPOCAR only, after membership-application-v7.sql (compatible with v9 and assistance v1).
-- Restore applicant-only column grants missing on installations still carrying the v6 UPDATE grant.
-- No data writes, no table-level UPDATE, no change to RLS, decisions or assistance permissions.
begin;
do $$ begin
 if not exists(select 1 from pg_class where oid=to_regclass('public.membership_applications') and relrowsecurity)
 or not exists(select 1 from pg_policy where polrelid=to_regclass('public.membership_applications') and polname='membership_draft_update' and polcmd='w')
 or to_regprocedure('public.membership_applications_guard()') is null then
  raise exception 'application_schema_not_ready';
 end if;
end $$;
grant update (
 full_name,email,file_path,filename,status,requested_category,
 first_name,last_name,birth_date,birth_place,tax_code,phone,address,postal_code,city,province,
 motivation,applicant_notes,statute_accepted_at,regulation_accepted_at,admission_requested_at,
 rules_commitment_at,privacy_accepted_at,communications_consent_at,declarations_version,application_kind
) on public.membership_applications to authenticated;
NOTIFY pgrst,'reload schema';
commit;
