-- Supabase Auth school roles. This preserves id, email, user_id, and password.
-- Passwords are handled only by Supabase Auth; the app never reads/writes the
-- legacy public.school_users.password column.

alter table public.school_users add column if not exists role text;
alter table public.school_users add column if not exists status text;
alter table public.school_users add column if not exists full_name text;

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.school_users'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%role%' or pg_get_constraintdef(oid) ilike '%status%')
  loop
    execute format('alter table public.school_users drop constraint %I', c.conname);
  end loop;
end $$;

update public.school_users
set role = case lower(coalesce(role, ''))
  when 'principal' then 'principal'
  when 'administrator' then 'principal'
  else 'teacher'
end;
update public.school_users
set status = case
  when lower(coalesce(status, '')) in ('active', 'invited', 'disabled') then lower(status)
  when user_id is not null then 'active'
  else 'invited'
end;
alter table public.school_users alter column role set default 'teacher';
alter table public.school_users alter column role set not null;
alter table public.school_users alter column status set default 'invited';
alter table public.school_users alter column status set not null;
-- Preserve legacy password values but allow Auth-managed rows to leave it null.
alter table public.school_users alter column password drop not null;
alter table public.school_users add constraint school_users_role_check check (role in ('principal', 'teacher'));
alter table public.school_users add constraint school_users_status_check check (status in ('invited', 'active', 'disabled'));

-- Replace this email with the Principal account already created in Supabase
-- Authentication -> Users. The Auth account must exist before running this.
update public.school_users su
set user_id = au.id, role = 'principal', status = 'active'
from auth.users au
where lower(su.email) = lower('principal@example.com')
  and lower(au.email) = lower('principal@example.com');
insert into public.school_users(email, user_id, role, status, full_name)
select lower(au.email), au.id, 'principal', 'active', coalesce(au.raw_user_meta_data->>'full_name', 'Principal')
from auth.users au
where lower(au.email) = lower('principal@example.com')
  and not exists (select 1 from public.school_users su where lower(su.email) = lower(au.email));

create or replace function public.school_is_active_principal()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.school_users su
    where su.user_id::text = (select auth.uid())::text
      and su.role = 'principal' and su.status = 'active'
  )
$$;
revoke all on function public.school_is_active_principal() from public;
grant execute on function public.school_is_active_principal() to authenticated;

alter table public.school_users enable row level security;
-- Drop only policies on school_users; its columns and data remain in place.
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'school_users'
  loop execute format('drop policy %I on public.school_users', p.policyname); end loop;
end $$;
create policy school_users_read_own_or_principal on public.school_users for select to authenticated
using (
  public.school_is_active_principal()
  or user_id::text = (select auth.uid())::text
  or lower(email) = lower(coalesce((select auth.jwt())->>'email', ''))
);
create policy school_users_principal_insert on public.school_users for insert to authenticated
with check (public.school_is_active_principal());
create policy school_users_principal_update on public.school_users for update to authenticated
using (public.school_is_active_principal()) with check (public.school_is_active_principal());
create policy school_users_principal_delete on public.school_users for delete to authenticated
using (public.school_is_active_principal());

-- Never grant the legacy password column to browser clients.
revoke all on public.school_users from anon, authenticated;
grant select (id, email, user_id, role, status, full_name) on public.school_users to authenticated;
grant insert (email, user_id, role, status, full_name) on public.school_users to authenticated;
grant update (email, user_id, role, status, full_name) on public.school_users to authenticated;
grant delete on public.school_users to authenticated;

-- Teacher Auth users are created by the server-only invite-teacher Edge Function.
notify pgrst, 'reload schema';
