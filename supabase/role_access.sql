-- Run once in the Supabase SQL Editor to install Supabase Auth roles,
-- teacher invitations, and row-level policies for the existing school tables.

create table if not exists public.school_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role text not null check (role in ('principal', 'class_teacher', 'subject_teacher')),
  active boolean not null default true,
  class_name text,
  subject text,
  created_at timestamptz not null default now(),
  constraint school_user_assignment_check check (
    (role = 'principal' and class_name is null and subject is null)
    or (role = 'class_teacher' and class_name is not null and subject is null)
    or (role = 'subject_teacher' and subject is not null and class_name is null)
  )
);
create table if not exists public.school_user_classes (
  user_id uuid not null references public.school_users(user_id) on delete cascade,
  class_name text not null,
  primary key (user_id, class_name)
);
create table if not exists public.teacher_invites (
  email text primary key,
  full_name text not null,
  role text not null check (role in ('class_teacher', 'subject_teacher')),
  class_name text,
  subject text,
  assigned_classes text[] not null default '{}',
  created_by uuid not null references public.school_users(user_id),
  created_at timestamptz not null default now(),
  constraint teacher_invite_assignment_check check (
    (role = 'class_teacher' and class_name is not null and subject is null)
    or (role = 'subject_teacher' and subject is not null and cardinality(assigned_classes) > 0)
  )
);

create or replace function public.current_school_role()
returns text language sql stable security definer set search_path = public
as $$ select role from public.school_users where user_id = (select auth.uid()) and active = true limit 1 $$;
create or replace function public.is_school_principal()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_school_role() = 'principal', false) $$;
create or replace function public.has_school_account()
returns boolean language sql stable security definer set search_path = public
as $$ select public.current_school_role() is not null $$;
create or replace function public.school_class_key(class_value text)
returns text language sql immutable
as $$
  select case
    when lower(trim(coalesce(class_value, ''))) ~ '^(basic|class|grade)?[[:space:]]*[1-6]$'
      then 'basic ' || regexp_replace(lower(trim(class_value)), '^(basic|class|grade)?[[:space:]]*', '')
    when lower(trim(coalesce(class_value, ''))) ~ '^jhs[[:space:]]*[1-3]$'
      then 'jhs ' || regexp_replace(lower(trim(class_value)), '^jhs[[:space:]]*', '')
    else lower(trim(coalesce(class_value, '')))
  end
$$;
create or replace function public.school_class_allowed(class_value text)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_school_principal() or exists (
    select 1 from public.school_users u join public.school_user_classes c on c.user_id = u.user_id
    where u.user_id = (select auth.uid()) and u.active = true
      and public.school_class_key(c.class_name) = public.school_class_key(class_value)
  )
$$;
create or replace function public.school_record_class(class_value text, student_key text)
returns text language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(trim(class_value), ''), (
    select s.class_name from public.students s where s.student_id::text = student_key limit 1
  ))
$$;
create or replace function public.school_subject_class_allowed(subject_value text, class_value text)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_school_principal()
    or (public.current_school_role() = 'class_teacher' and public.school_class_allowed(class_value))
    or exists (
      select 1 from public.school_users u join public.school_user_classes c on c.user_id = u.user_id
      where u.user_id = (select auth.uid()) and u.active = true and u.role = 'subject_teacher'
        and lower(trim(u.subject)) = lower(trim(coalesce(subject_value, '')))
        and public.school_class_key(c.class_name) = public.school_class_key(class_value)
    )
$$;

create or replace function public.attach_teacher_invitation()
returns trigger language plpgsql security definer set search_path = public, auth
as $$
declare invite public.teacher_invites%rowtype;
begin
  select * into invite from public.teacher_invites where lower(email) = lower(new.email) for update;
  if not found then return new; end if;
  insert into public.school_users(user_id, email, full_name, role, active, class_name, subject)
    values (new.id, lower(new.email), invite.full_name, invite.role, true, invite.class_name, invite.subject)
    on conflict (user_id) do update set email = excluded.email, full_name = excluded.full_name,
      role = excluded.role, active = true, class_name = excluded.class_name, subject = excluded.subject;
  delete from public.school_user_classes where user_id = new.id;
  insert into public.school_user_classes(user_id, class_name)
    select new.id, class_value from unnest(invite.assigned_classes) as class_value on conflict do nothing;
  delete from public.teacher_invites where email = invite.email;
  return new;
end;
$$;
drop trigger if exists attach_teacher_invitation_after_signup on auth.users;
create trigger attach_teacher_invitation_after_signup after insert on auth.users
for each row execute function public.attach_teacher_invitation();

create or replace function public.assign_existing_teacher_invite(invite_email text)
returns boolean language plpgsql security definer set search_path = public, auth
as $$
declare invite public.teacher_invites%rowtype; target_user auth.users%rowtype;
begin
  if not public.is_school_principal() then raise exception 'Principal access required'; end if;
  select * into invite from public.teacher_invites where lower(email) = lower(invite_email) for update;
  if not found then raise exception 'Teacher invitation not found'; end if;
  select * into target_user from auth.users where lower(email) = lower(invite_email) limit 1;
  if not found then return false; end if;
  insert into public.school_users(user_id, email, full_name, role, active, class_name, subject)
    values (target_user.id, lower(target_user.email), invite.full_name, invite.role, true, invite.class_name, invite.subject)
    on conflict (user_id) do update set email = excluded.email, full_name = excluded.full_name,
      role = excluded.role, active = true, class_name = excluded.class_name, subject = excluded.subject;
  delete from public.school_user_classes where user_id = target_user.id;
  insert into public.school_user_classes(user_id, class_name)
    select target_user.id, class_value from unnest(invite.assigned_classes) as class_value on conflict do nothing;
  delete from public.teacher_invites where email = invite.email;
  return true;
end;
$$;

alter table public.school_users enable row level security;
alter table public.school_user_classes enable row level security;
alter table public.teacher_invites enable row level security;
drop policy if exists school_users_read on public.school_users;
create policy school_users_read on public.school_users for select to authenticated
  using (user_id = (select auth.uid()) or public.is_school_principal());
drop policy if exists school_users_principal_update on public.school_users;
create policy school_users_principal_update on public.school_users for update to authenticated
  using (public.is_school_principal()) with check (public.is_school_principal());
drop policy if exists school_user_classes_read on public.school_user_classes;
create policy school_user_classes_read on public.school_user_classes for select to authenticated
  using (user_id = (select auth.uid()) or public.is_school_principal());
drop policy if exists school_user_classes_principal_manage on public.school_user_classes;
create policy school_user_classes_principal_manage on public.school_user_classes for all to authenticated
  using (public.is_school_principal()) with check (public.is_school_principal());
drop policy if exists teacher_invites_principal_manage on public.teacher_invites;
create policy teacher_invites_principal_manage on public.teacher_invites for all to authenticated
  using (public.is_school_principal()) with check (public.is_school_principal() and created_by = (select auth.uid()));

-- Remove older policies on these tables; permissive policies otherwise combine with OR.
do $$
declare t text; p record;
begin
  foreach t in array array['students', 'scores', 'attendance', 'subjects'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
        execute format('drop policy %I on public.%I', p.policyname, t);
      end loop;
    end if;
  end loop;
end $$;
create policy students_role_read on public.students for select to authenticated
  using (public.has_school_account() and public.school_class_allowed(class_name));
create policy students_principal_manage on public.students for all to authenticated
  using (public.is_school_principal()) with check (public.is_school_principal());
create policy scores_role_read on public.scores for select to authenticated
  using (public.has_school_account() and public.school_subject_class_allowed(subject, public.school_record_class(class_name, student_id::text)));
create policy scores_role_insert on public.scores for insert to authenticated
  with check (public.school_subject_class_allowed(subject, public.school_record_class(class_name, student_id::text)));
create policy scores_role_update on public.scores for update to authenticated
  using (public.school_subject_class_allowed(subject, public.school_record_class(class_name, student_id::text)))
  with check (public.school_subject_class_allowed(subject, public.school_record_class(class_name, student_id::text)));
create policy scores_principal_delete on public.scores for delete to authenticated
  using (public.is_school_principal());
create policy attendance_role_read on public.attendance for select to authenticated
  using (public.has_school_account() and (public.is_school_principal() or
    (public.current_school_role() = 'class_teacher' and public.school_class_allowed(public.school_record_class(class_name, student_id::text)))));
create policy attendance_role_insert on public.attendance for insert to authenticated
  with check (public.is_school_principal() or
    (public.current_school_role() = 'class_teacher' and public.school_class_allowed(public.school_record_class(class_name, student_id::text))));
create policy attendance_role_update on public.attendance for update to authenticated
  using (public.is_school_principal() or
    (public.current_school_role() = 'class_teacher' and public.school_class_allowed(public.school_record_class(class_name, student_id::text))))
  with check (public.is_school_principal() or
    (public.current_school_role() = 'class_teacher' and public.school_class_allowed(public.school_record_class(class_name, student_id::text))));
create policy attendance_principal_delete on public.attendance for delete to authenticated
  using (public.is_school_principal());
create policy subjects_authenticated_read on public.subjects for select to authenticated
  using (public.has_school_account());
create policy subjects_principal_manage on public.subjects for all to authenticated
  using (public.is_school_principal()) with check (public.is_school_principal());

revoke all on public.school_users, public.school_user_classes, public.teacher_invites from anon;
revoke all on public.students, public.scores, public.attendance, public.subjects from anon;
grant select, update on public.school_users to authenticated;
grant select, insert, update, delete on public.school_user_classes, public.teacher_invites to authenticated;
grant select, insert, update, delete on public.students, public.scores, public.attendance, public.subjects to authenticated;
grant execute on function public.assign_existing_teacher_invite(text) to authenticated;

-- Bootstrap the Principal Auth account first, then insert its profile:
-- insert into public.school_users(user_id, email, full_name, role)
-- values ('AUTH-USER-UUID', 'principal@school.com', 'School Principal', 'principal');
