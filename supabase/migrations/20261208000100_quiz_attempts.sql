begin;

create table public.quiz_attempts (
  student_id uuid not null references public.members(id) on delete cascade,
  id uuid not null,
  course_id uuid not null,
  course_version_id uuid not null,
  level_id uuid not null,
  activity_id uuid not null,
  submitted_at timestamptz not null default clock_timestamp(),
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  grade jsonb not null check (jsonb_typeof(grade) = 'object'),
  primary key (student_id, id),
  foreign key (course_id, course_version_id)
    references public.course_versions(course_id, id) on delete cascade
);

create index quiz_attempts_history_idx on public.quiz_attempts
  (student_id, course_version_id, level_id, activity_id, submitted_at desc, id desc);
create index quiz_attempts_version_idx on public.quiz_attempts (course_id, course_version_id);

alter table public.quiz_attempts enable row level security;
revoke all on public.quiz_attempts from public, anon, authenticated, service_role;
grant select on public.quiz_attempts to service_role;

-- Keep the published assessment grading rules in one place.
revoke execute on function public.student_grade_activity(uuid, uuid, uuid, jsonb) from authenticated;
alter function public.student_grade_activity(uuid, uuid, uuid, jsonb)
  set schema train_e_private;

create function public.student_grade_activity(
  p_course uuid, p_level uuid, p_activity uuid, p_answers jsonb,
  p_attempt_id uuid default gen_random_uuid()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  student uuid := auth.uid();
  pinned uuid;
  activity jsonb;
  answers jsonb;
  grade jsonb;
  attempt public.quiz_attempts%rowtype;
begin
  if p_attempt_id is null or jsonb_typeof(p_answers) is distinct from 'object'
    or octet_length(p_answers::text) > 1000000 then
    raise exception 'Invalid answers payload' using errcode = '22023';
  end if;

  select e.course_version_id into pinned
  from public.enrollments e
  where e.student_id = student and e.course_id = p_course
    and train_e_private.has_role('student') and e.course_version_id is not null
  for share;
  if not found then
    raise exception 'Course access required' using errcode = '42501';
  end if;

  select a.item into activity
  from public.course_versions v
  cross join lateral jsonb_array_elements(v.outline->0->'levels'->0->'activities') a(item)
  where v.id = pinned and v.course_id = p_course
    and v.outline->0->'levels'->0->>'id' = p_level::text
    and a.item->>'id' = p_activity::text and a.item->>'kind' <> 'lesson';
  if not found then
    raise exception 'Assessment is locked or unavailable' using errcode = '42501';
  end if;

  -- Retain only responses to published questions, using the shapes understood by the grader.
  select coalesce(jsonb_object_agg(a.key, a.value), '{}'::jsonb) into answers
  from jsonb_each(p_answers) a
  join lateral jsonb_array_elements(activity->'assessment'->'questions') q(item)
    on q.item->>'id' = a.key
  where case when q.item->>'type' = 'multiple_select' then
    case when jsonb_typeof(a.value) = 'array' then
      not exists (select from jsonb_array_elements(a.value) choice where jsonb_typeof(choice) <> 'string')
    else false end
  else jsonb_typeof(a.value) = 'string' end;

  grade := train_e_private.student_grade_activity(p_course, p_level, p_activity, answers);
  insert into public.quiz_attempts (
    student_id, id, course_id, course_version_id, level_id, activity_id, answers, grade
  ) values (student, p_attempt_id, p_course, pinned, p_level, p_activity, answers, grade)
  on conflict (student_id, id) do nothing
  returning * into attempt;

  if not found then
    select * into strict attempt from public.quiz_attempts
    where student_id = student and id = p_attempt_id;
    if (attempt.course_id, attempt.course_version_id, attempt.level_id, attempt.activity_id, attempt.answers)
        is distinct from (p_course, pinned, p_level, p_activity, answers) then
      raise exception 'Attempt identifier already used' using errcode = '22023';
    end if;
  end if;

  return attempt.grade || jsonb_build_object(
    'attemptId', attempt.id, 'submittedAt', attempt.submitted_at
  );
end;
$$;

create function public.student_quiz_attempts(
  p_course uuid, p_level uuid, p_activity uuid, p_before uuid default null
) returns table (id uuid, submitted_at timestamptz, grade jsonb)
language sql stable security definer set search_path = ''
as $$
  with scoped as (
    select a.id, a.submitted_at, a.grade
    from public.enrollments e
    join public.course_versions v on (v.course_id, v.id) = (e.course_id, e.course_version_id)
    join public.quiz_attempts a on
      (a.student_id, a.course_id, a.course_version_id) = (e.student_id, e.course_id, e.course_version_id)
    where e.student_id = auth.uid() and e.course_id = p_course and train_e_private.has_role('student')
      and v.outline->0->'levels'->0->>'id' = p_level::text
      and a.level_id = p_level and a.activity_id = p_activity
  )
  select a.id, a.submitted_at, a.grade
  from scoped a
  where p_before is null or
    (a.submitted_at, a.id) < (select b.submitted_at, b.id from scoped b where b.id = p_before)
  order by a.submitted_at desc, a.id desc
  limit 10;
$$;

revoke all on function public.student_grade_activity(uuid, uuid, uuid, jsonb, uuid),
  public.student_quiz_attempts(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.student_grade_activity(uuid, uuid, uuid, jsonb, uuid),
  public.student_quiz_attempts(uuid, uuid, uuid, uuid) to authenticated;

commit;
