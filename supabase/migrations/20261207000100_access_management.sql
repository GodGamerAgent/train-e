begin;

create schema if not exists train_e_private;
revoke all on schema train_e_private from public, anon, authenticated;

create type public.train_e_role as enum ('admin', 'instructor', 'interviewer', 'student');

create table public.members (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique check (email = lower(email) and length(email) <= 254)
);

create table public.member_roles (
  member_id uuid not null references public.members(id) on delete cascade,
  role public.train_e_role not null,
  primary key (member_id, role)
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(btrim(title)) between 1 and 160)
);

create table public.course_drafts (
  course_id uuid primary key references public.courses(id) on delete cascade,
  working_title text not null check (length(btrim(working_title)) between 1 and 160)
);

create table public.instructor_assignments (
  instructor_id uuid not null references public.members(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  primary key (instructor_id, course_id)
);

create table public.enrollments (
  student_id uuid not null references public.members(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  primary key (student_id, course_id)
);

create index instructor_assignments_course_idx on public.instructor_assignments (course_id);
create index enrollments_course_idx on public.enrollments (course_id);

create function train_e_private.sync_member() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.email is not null and new.email <> '' then
    insert into public.members (id, email)
    values (new.id, lower(new.email))
    on conflict (id) do update set email = excluded.email;
  end if;
  return new;
end;
$$;
revoke all on function train_e_private.sync_member() from public, anon, authenticated;

create trigger train_e_sync_member after insert or update of email on auth.users
for each row execute function train_e_private.sync_member();

insert into public.members (id, email)
select id, lower(email) from auth.users where nullif(email, '') is not null;

create function train_e_private.has_role(required public.train_e_role, person uuid default auth.uid())
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.member_roles where member_id = person and role = required
  );
$$;

create function train_e_private.is_enrolled(target_course uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select train_e_private.has_role('student') and exists (
    select 1 from public.enrollments where student_id = auth.uid() and course_id = target_course
  );
$$;

create function train_e_private.can_instruct(target_course uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select train_e_private.has_role('instructor') and exists (
    select 1 from public.instructor_assignments where instructor_id = auth.uid() and course_id = target_course
  );
$$;

revoke all on function train_e_private.has_role(public.train_e_role, uuid), train_e_private.is_enrolled(uuid), train_e_private.can_instruct(uuid) from public, anon, authenticated;
grant execute on function train_e_private.has_role(public.train_e_role, uuid), train_e_private.is_enrolled(uuid), train_e_private.can_instruct(uuid) to authenticated;

alter table public.members enable row level security;
alter table public.member_roles enable row level security;
alter table public.courses enable row level security;
alter table public.course_drafts enable row level security;
alter table public.instructor_assignments enable row level security;
alter table public.enrollments enable row level security;

revoke all on public.members, public.member_roles, public.courses, public.course_drafts, public.instructor_assignments, public.enrollments from public, anon, authenticated;
grant select on public.members, public.member_roles, public.courses, public.course_drafts, public.instructor_assignments, public.enrollments to authenticated;
grant insert, delete on public.member_roles, public.instructor_assignments, public.enrollments to authenticated;
grant update (working_title) on public.course_drafts to authenticated;
grant all on public.members, public.member_roles, public.courses, public.course_drafts, public.instructor_assignments, public.enrollments to service_role;

create policy members_read on public.members for select to authenticated
using (id = (select auth.uid()) or (select train_e_private.has_role('admin')));

create policy roles_read on public.member_roles for select to authenticated
using (member_id = (select auth.uid()) or (select train_e_private.has_role('admin')));
create policy roles_grant on public.member_roles for insert to authenticated
with check ((select train_e_private.has_role('admin')));
create policy roles_revoke on public.member_roles for delete to authenticated
using ((select train_e_private.has_role('admin')) and (role <> 'admin' or member_id <> (select auth.uid())));

create policy course_read on public.courses for select to authenticated
using ((select train_e_private.has_role('admin')) or train_e_private.is_enrolled(id) or train_e_private.can_instruct(id));

create policy draft_read on public.course_drafts for select to authenticated
using (train_e_private.can_instruct(course_id));
create policy draft_update on public.course_drafts for update to authenticated
using (train_e_private.can_instruct(course_id))
with check (train_e_private.can_instruct(course_id));

create policy enrollment_read on public.enrollments for select to authenticated
using (student_id = (select auth.uid()) or (select train_e_private.has_role('admin')));
create policy enrollment_grant on public.enrollments for insert to authenticated
with check ((select train_e_private.has_role('admin')) and train_e_private.has_role('student', student_id));
create policy enrollment_revoke on public.enrollments for delete to authenticated
using ((select train_e_private.has_role('admin')));

create policy instructor_assignment_read on public.instructor_assignments for select to authenticated
using (instructor_id = (select auth.uid()) or (select train_e_private.has_role('admin')));
create policy instructor_assignment_grant on public.instructor_assignments for insert to authenticated
with check ((select train_e_private.has_role('admin')) and train_e_private.has_role('instructor', instructor_id));
create policy instructor_assignment_revoke on public.instructor_assignments for delete to authenticated
using ((select train_e_private.has_role('admin')));

commit;
