begin;
create table if not exists public.member_benefits (
  id uuid primary key default gen_random_uuid(),
  business text not null check (length(btrim(business)) between 1 and 160),
  benefit text not null check (length(btrim(benefit)) between 1 and 1200),
  conditions text not null default '' check (length(conditions)<=2000),
  redemption text not null check (length(btrim(redemption)) between 1 and 1200),
  published boolean not null default false,
  revision integer not null default 1
);
alter table public.member_benefits
  add column if not exists logo text check (length(logo) <= 131072 and logo ~ '^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$'),
  add column if not exists social_links text[] not null default '{}';
alter table public.member_benefits enable row level security;
revoke all on public.member_benefits from public, anon, authenticated;
revoke select (redemption) on public.member_benefits from public, anon, authenticated;
grant select (id,business,benefit,conditions,published,revision,logo,social_links)
  on public.member_benefits to anon, authenticated;
grant insert(id,business,benefit,conditions,redemption,published,logo,social_links),update(business,benefit,conditions,redemption,published,logo,social_links),delete
  on public.member_benefits to authenticated;

drop policy if exists benefits_online on public.member_benefits;
create policy benefits_online on public.member_benefits for select to anon,authenticated using (published);
drop policy if exists benefits_admin on public.member_benefits;
create policy benefits_admin on public.member_benefits for all to authenticated
  using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create or replace function public.member_benefit_revision() returns trigger language plpgsql set search_path='' as $$
begin
  new.revision:=old.revision+1;
  return new;
end $$;
drop trigger if exists member_benefit_revision on public.member_benefits;
create trigger member_benefit_revision before update on public.member_benefits
  for each row execute function public.member_benefit_revision();

-- Requires membership-sync-v14.sql on the public site's Supabase instance.
-- _viewer binds the response to the account that requested it, including on session changes.
create or replace function public.list_member_benefits(_viewer uuid default null, _manage boolean default false)
returns table (
  id uuid, business text, benefit text, conditions text, redemption text,
  published boolean, revision integer, logo text, social_links text[]
)
language sql stable security definer set search_path = '' as $$
  with access as (
    select
      coalesce(_manage and _viewer = auth.uid() and public.has_role(auth.uid(),'admin'), false) as can_manage,
      exists (
        select 1
        from public.member_public_status s
        where s.user_id = auth.uid()
          and s.user_id = _viewer
          and s.membership_status = 'active'
          and s.admission_status is distinct from 'not_admitted'
          and (
            (s.admission_status = 'confirmed' and s.admission_source in ('board_resolution','historical_register'))
            or exists (
              select 1
              from public.membership_applications a
              where a.user_id = s.user_id
                and a.treasury_member_id = s.treasury_member_id
                and a.status = 'approved'
                and isfinite(a.approved_at)
            )
          )
      ) as can_redeem
  )
  select b.id, b.business, b.benefit, b.conditions,
    case when a.can_manage or a.can_redeem then b.redemption end,
    b.published, b.revision, b.logo, b.social_links
  from public.member_benefits b
  cross join access a
  where case when _manage then a.can_manage else b.published end
  order by b.business, b.id;
$$;
revoke all on function public.list_member_benefits(uuid, boolean) from public, anon, authenticated;
grant execute on function public.list_member_benefits(uuid, boolean) to anon, authenticated;
commit;
