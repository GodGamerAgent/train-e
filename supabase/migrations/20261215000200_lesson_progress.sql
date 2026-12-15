begin;

create table train_e_private.lesson_progress (
  id uuid not null default gen_random_uuid(),
  student_id uuid not null references public.members(id) on delete cascade,
  version_id uuid not null references public.course_versions(id) on delete cascade,
  activity_id uuid not null,
  finish_requested_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  primary key (student_id, version_id, activity_id)
);

alter table public.xp_awards drop constraint xp_awards_source_kind_check;
alter table public.xp_awards add constraint xp_awards_source_kind_check
  check (source_kind in ('assessment', 'coding', 'lesson'));

alter function train_e_private.validate_outline(jsonb, boolean) rename to validate_outline_before_progress;
create function train_e_private.validate_outline(outline jsonb, publishing boolean)
returns void language plpgsql set search_path = ''
as $$
declare
  entry record;
  exercises jsonb;
begin
  perform train_e_private.validate_outline_before_progress(outline, publishing);
  for entry in
    select a as lesson, l->'activities' as activities
    from jsonb_array_elements(outline) m
    cross join lateral jsonb_array_elements(m->'levels') l
    cross join lateral jsonb_array_elements(l->'activities') a
    where a->>'kind' = 'lesson'
  loop
    if (entry.lesson ? 'xp' and (jsonb_typeof(entry.lesson->'xp') is distinct from 'number'
        or not coalesce(entry.lesson->>'xp' ~ '^[0-9]{1,4}$', false)
        or (entry.lesson->>'xp')::numeric > 1000))
      or (entry.lesson ? 'finishMode' and not coalesce(entry.lesson->>'finishMode' in ('button','script'), false))
    then raise exception 'Invalid lesson completion settings' using errcode = '22023'; end if;
    if publishing and entry.lesson->>'finishMode' = 'script' and not exists (
      select from jsonb_array_elements(coalesce(entry.lesson->'blocks','[]'::jsonb)) b where b->>'type' = 'interactive'
    ) then raise exception 'Script finish requires an interactive lesson block' using errcode = '22023'; end if;
    if not entry.lesson ? 'exercises' then continue; end if;
    exercises := entry.lesson->'exercises';
    if jsonb_typeof(exercises) is distinct from 'array' then
      raise exception 'Invalid lesson exercises' using errcode = '22023';
    end if;
    if jsonb_array_length(exercises) > 24 or exists (
      select from jsonb_array_elements(exercises) x
      where jsonb_typeof(x->'required') is distinct from 'boolean'
        or not exists (select from jsonb_array_elements(entry.activities) a
          where a->>'id' = x->>'activityId' and a->>'kind' in ('quiz','coding'))
    ) or exists (
      select from jsonb_array_elements(exercises) x group by x->>'activityId' having count(*) > 1
    ) then raise exception 'Attach each quiz or coding problem from this level at most once' using errcode = '22023'; end if;
  end loop;
end;
$$;
revoke all on function train_e_private.validate_outline(jsonb, boolean) from public, anon, authenticated;

create function train_e_private.course_levels(outline jsonb)
returns table (milestone_id uuid, level_id uuid, level_order bigint, level_data jsonb)
language sql immutable set search_path = ''
as $$
  select (m->>'id')::uuid, (l->>'id')::uuid, row_number() over (order by mi, li), l
  from jsonb_array_elements(outline) with ordinality milestones(m,mi)
  cross join lateral jsonb_array_elements(m->'levels') with ordinality levels(l,li);
$$;

create function train_e_private.activity_complete(student uuid, version uuid, item jsonb)
returns boolean language sql stable set search_path = ''
as $$
  select case
    when item->>'kind' = 'lesson' then exists (
      select from train_e_private.lesson_progress p where (p.student_id,p.version_id,p.activity_id) =
        (student,version,(item->>'id')::uuid) and p.completed_at is not null)
    when item->>'kind' = 'coding' then exists (
      select from train_e_private.coding_jobs j where (j.student_id,j.version_id,j.activity_id) =
        (student,version,(item->>'id')::uuid) and j.mode = 'submit' and j.verdict = 'accepted')
    when item->>'kind' in ('quiz','practice','problem_set','test','assignment') then exists (
      select from public.quiz_attempts q where (q.student_id,q.course_version_id,q.activity_id) =
        (student,version,(item->>'id')::uuid)
      and jsonb_array_length(q.grade->'results') > 0
      and not exists (select from jsonb_array_elements(q.grade->'results') r where r->>'status' is distinct from 'correct'))
    else false
  end;
$$;

create function train_e_private.level_complete(student uuid, version uuid, level_data jsonb)
returns boolean language sql stable set search_path = ''
as $$
  select not exists (
    select from jsonb_array_elements(level_data->'activities') a
    where a->>'required' = 'true' and not train_e_private.activity_complete(student,version,a)
  );
$$;

create function train_e_private.level_open(student uuid, version uuid, outline jsonb, target uuid)
returns boolean language sql stable set search_path = ''
as $$
  with levels as (select * from train_e_private.course_levels(outline))
  select exists (
    select from levels l where l.level_id = target and not exists (
      select from levels prior where prior.level_order < l.level_order
        and not train_e_private.level_complete(student,version,prior.level_data)
    )
  );
$$;

create or replace function train_e_private.open_activity(p_course uuid, p_level uuid, p_activity uuid)
returns table (version_id uuid, activity jsonb)
language sql stable security definer set search_path = ''
as $$
  select e.course_version_id, a.item from public.enrollments e
  join public.course_versions v on (v.course_id, v.id) = (e.course_id, e.course_version_id)
  cross join lateral train_e_private.course_levels(v.outline) l
  cross join lateral jsonb_array_elements(l.level_data->'activities') a(item)
  where e.student_id = auth.uid() and e.course_id = p_course and train_e_private.has_role('student')
    and l.level_id = p_level and a.item->>'id' = p_activity::text
    and train_e_private.level_open(e.student_id,v.id,v.outline,p_level);
$$;

create function train_e_private.student_level_activities(items jsonb, opened boolean, student uuid, version uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(s || jsonb_build_object('completed',train_e_private.activity_complete(student,version,a))
    || case when opened and a->>'kind' = 'lesson' then jsonb_strip_nulls(jsonb_build_object(
      'xp',a->'xp','finishMode',a->'finishMode','exercises',a->'exercises',
      'finishRequested',exists (select from train_e_private.lesson_progress p
        where (p.student_id,p.version_id,p.activity_id) = (student,version,(a->>'id')::uuid))
    )) else '{}'::jsonb end order by pos), '[]'::jsonb)
  from jsonb_array_elements(items) with ordinality original(a,pos)
  join jsonb_array_elements(train_e_private.student_safe_activities(items,opened)) with ordinality safe(s,sp)
    on sp = pos;
$$;

create or replace function public.student_course(p_course uuid,p_level text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  student uuid := auth.uid();
  pinned uuid;
  snapshot public.course_versions%rowtype;
  requested record;
  course_map jsonb;
begin
  select e.course_version_id into pinned from public.enrollments e
  where e.student_id = student and e.course_id = p_course and train_e_private.has_role('student');
  if not found then return null; end if;
  if pinned is null then
    if p_level is not null then return null; end if;
    return jsonb_build_object('version',null);
  end if;
  select * into snapshot from public.course_versions where id = pinned and course_id = p_course;
  if p_level is not null then
    select * into requested from train_e_private.course_levels(snapshot.outline) l
    where l.level_id::text = p_level;
    if not found or not train_e_private.level_open(student,pinned,snapshot.outline,requested.level_id) then return null; end if;
    return jsonb_build_object('title',requested.level_data->'title','courseTitle',snapshot.title,'version',snapshot.number,
      'activities',train_e_private.student_level_activities(requested.level_data->'activities',true,student,pinned));
  end if;
  with levels as (
    select *,train_e_private.level_complete(student,pinned,level_data) as done
    from train_e_private.course_levels(snapshot.outline)
  ), access as (
    select *,coalesce(bool_and(done) over (order by level_order rows between unbounded preceding and 1 preceding),true) as opened
    from levels
  )
  select jsonb_agg(jsonb_build_object('id',m->'id','title',m->'title','levels',coalesce((
    select jsonb_agg(jsonb_build_object('id',l.level_id,'title',l.level_data->'title','open',l.opened,
      'completed',l.opened and l.done,
      'activities',train_e_private.student_level_activities(l.level_data->'activities',l.opened,student,pinned)) order by l.level_order)
    from access l where l.milestone_id::text = m->>'id'
  ),'[]'::jsonb)) order by pos) into course_map
  from jsonb_array_elements(snapshot.outline) with ordinality milestones(m,pos);
  return jsonb_build_object('title',snapshot.title,'version',snapshot.number,'milestones',coalesce(course_map,'[]'::jsonb));
end;
$$;

create function train_e_private.complete_lessons(student uuid, version uuid, target_level uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  entry record;
  completed_id uuid;
begin
  for entry in
    select p.activity_id, a as lesson, l.level_data->'activities' as items, v.course_id, v.title
    from train_e_private.lesson_progress p
    join public.course_versions v on v.id = p.version_id
    cross join lateral train_e_private.course_levels(v.outline) l
    cross join lateral jsonb_array_elements(l.level_data->'activities') a
    where p.student_id = student and p.version_id = version and p.completed_at is null
      and l.level_id = target_level and a->>'id' = p.activity_id::text
  loop
    if exists (
      select from jsonb_array_elements(coalesce(entry.lesson->'exercises','[]'::jsonb)) x
      join lateral jsonb_array_elements(entry.items) a on a->>'id' = x->>'activityId'
      where x->>'required' = 'true' and not train_e_private.activity_complete(student,version,a)
    ) then continue; end if;
    update train_e_private.lesson_progress p set completed_at = clock_timestamp()
    where (p.student_id,p.version_id,p.activity_id) = (student,version,entry.activity_id)
      and p.completed_at is null returning p.id into completed_id;
    if found then
      perform train_e_private.record_xp_award(student,entry.course_id,version,target_level,entry.activity_id,
        'activity','lesson',completed_id,entry.title,entry.lesson->>'title',
        coalesce((entry.lesson->>'xp')::int,0));
    end if;
  end loop;
end;
$$;

create function public.student_finish_lesson(p_course uuid,p_level uuid,p_activity uuid,p_mode text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  lesson jsonb;
  finished boolean;
begin
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id,activity into pinned,lesson from train_e_private.open_activity(p_course,p_level,p_activity);
  if pinned is null or lesson->>'kind' is distinct from 'lesson'
    or p_mode is distinct from coalesce(lesson->>'finishMode','button')
    then raise exception 'Lesson finish is unavailable' using errcode = '42501'; end if;
  insert into train_e_private.lesson_progress (student_id,version_id,activity_id)
    values (auth.uid(),pinned,p_activity) on conflict do nothing;
  perform train_e_private.complete_lessons(auth.uid(),pinned,p_level);
  select completed_at is not null into finished from train_e_private.lesson_progress
  where (student_id,version_id,activity_id) = (auth.uid(),pinned,p_activity);
  return jsonb_build_object('completed',finished);
end;
$$;

create function train_e_private.reconcile_quiz_lessons() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform from public.enrollments where student_id = new.student_id and course_id = new.course_id for update;
  if found then perform train_e_private.complete_lessons(new.student_id,new.course_version_id,new.level_id); end if;
  return new;
end;
$$;

create function train_e_private.reconcile_coding_lessons() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform from public.enrollments e join public.course_versions v on v.course_id = e.course_id
  where e.student_id = new.student_id and v.id = new.version_id for update of e;
  if found then perform train_e_private.complete_lessons(new.student_id,new.version_id,new.level_id); end if;
  return new;
end;
$$;

create trigger reconcile_quiz_lessons after update of grade on public.quiz_attempts
for each row execute function train_e_private.reconcile_quiz_lessons();
create trigger reconcile_coding_lessons after update of verdict on train_e_private.coding_jobs
for each row when (new.mode = 'submit' and new.verdict = 'accepted' and old.verdict is distinct from new.verdict)
execute function train_e_private.reconcile_coding_lessons();

revoke all on function public.student_finish_lesson(uuid,uuid,uuid,text) from public, anon,authenticated;
grant execute on function public.student_finish_lesson(uuid,uuid,uuid,text) to authenticated;

create or replace function train_e_private.student_grade_activity(
  p_course uuid, p_level uuid, p_activity uuid, p_answers jsonb
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  pinned uuid;
  target_activity jsonb;
  question jsonb;
  q_id text;
  q_type text;
  q_points integer;
  submitted jsonb;
  expected_ids text[];
  submitted_ids text[];
  accepted_texts text[];
  submitted_text text;
  verdict text;
  parts jsonb;
  feedback jsonb;
  earned integer;
  results jsonb := '[]'::jsonb;
  auto_earned integer := 0;
  auto_possible integer := 0;
  total_possible integer := 0;
  has_written boolean := false;
begin
  if jsonb_typeof(p_answers) is distinct from 'object' then
    raise exception 'Invalid answers payload' using errcode = '22023';
  end if;

  select version_id, activity into pinned, target_activity
  from train_e_private.open_activity(p_course,p_level,p_activity);

  if target_activity is null or target_activity->>'kind' = 'lesson' then
    raise exception 'Assessment activity not found' using errcode = '22023';
  end if;

  for question in select value from jsonb_array_elements(coalesce(target_activity->'assessment'->'questions', '[]'::jsonb)) loop
    q_id := question->>'id';
    q_type := question->>'type';
    q_points := greatest(0, coalesce((question->>'points')::integer, 1));
    submitted := p_answers->q_id;
    total_possible := total_possible + q_points;
    earned := 0;
    feedback := null;

    if q_type = 'multiple_choice' then
      auto_possible := auto_possible + q_points;
      submitted_text := case when jsonb_typeof(submitted) = 'string' then submitted #>> '{}' else '' end;
      if submitted_text = '' then
        verdict := 'unanswered';
      elsif submitted_text = coalesce(question->'correctOptionIds'->>0, '') then
        verdict := 'correct';
        earned := q_points;
      else
        verdict := 'incorrect';
      end if;
      auto_earned := auto_earned + earned;

    elsif q_type = 'multiple_select' then
      auto_possible := auto_possible + q_points;
      select coalesce(array_agg(distinct v order by v), '{}') into expected_ids
      from jsonb_array_elements_text(coalesce(question->'correctOptionIds', '[]'::jsonb)) v;
      if jsonb_typeof(submitted) = 'array' then
        select coalesce(array_agg(distinct v order by v), '{}') into submitted_ids
        from jsonb_array_elements_text(submitted) v;
      else
        submitted_ids := '{}';
      end if;
      if cardinality(submitted_ids) = 0 then
        verdict := 'unanswered';
      elsif cardinality(expected_ids) > 0 and submitted_ids = expected_ids then
        verdict := 'correct';
        earned := q_points;
      else
        verdict := 'incorrect';
      end if;
      auto_earned := auto_earned + earned;

    elsif q_type = 'short_answer' then
      auto_possible := auto_possible + q_points;
      submitted_text := lower(btrim(case when jsonb_typeof(submitted) = 'string' then submitted #>> '{}' else '' end));
      select coalesce(array_agg(lower(btrim(v))), '{}') into accepted_texts
      from jsonb_array_elements_text(coalesce(question->'acceptedAnswers', '[]'::jsonb)) v
      where length(btrim(v)) > 0;
      if submitted_text = '' then
        verdict := 'unanswered';
      elsif submitted_text = any(accepted_texts) then
        verdict := 'correct';
        earned := q_points;
      else
        verdict := 'incorrect';
      end if;
      auto_earned := auto_earned + earned;

    elsif q_type in ('fill_in_the_blanks', 'matching') then
      auto_possible := auto_possible + q_points;
      parts := case when q_type = 'matching' then question->'matchPairs' else question->'blankAnswers' end;
      if jsonb_typeof(submitted) is distinct from 'array' then
        verdict := 'unanswered';
      elsif jsonb_array_length(submitted) <> jsonb_array_length(parts)
        or exists (select from jsonb_array_elements_text(submitted) v where v !~ '[^[:space:]]') then
        verdict := 'unanswered';
      else
        select jsonb_agg(jsonb_build_object(
          'correct', case when q_type = 'matching' then answer = part->>'rightId' else exists (
            select from jsonb_array_elements_text(part) accepted
            where accepted ~ '[^[:space:]]' and
              lower(regexp_replace(accepted, '^[[:space:]]+|[[:space:]]+$', '', 'g')) =
              lower(regexp_replace(answer, '^[[:space:]]+|[[:space:]]+$', '', 'g'))
          ) end,
          'expected', case when q_type = 'matching' then part->>'right' else (
            select btrim(accepted) from jsonb_array_elements_text(part) accepted
            where accepted ~ '[^[:space:]]' limit 1
          ) end
        ) order by position)
        into feedback
        from jsonb_array_elements(parts) with ordinality items(part, position)
        cross join lateral (select submitted->>((position - 1)::int) as answer) answers;
        if exists (select from jsonb_array_elements(feedback) item where item->>'correct' = 'false') then
          verdict := 'incorrect';
        else
          verdict := 'correct';
          earned := q_points;
        end if;
      end if;
      auto_earned := auto_earned + earned;

    else
      has_written := true;
      submitted_text := btrim(case when jsonb_typeof(submitted) = 'string' then submitted #>> '{}' else '' end);
      if submitted_text = '' then
        verdict := 'unanswered';
      else
        verdict := 'submitted';
      end if;
    end if;

    results := results || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'questionId', q_id,
      'status', verdict,
      'earnedPoints', earned,
      'partFeedback', feedback,
      'possiblePoints', q_points,
      'explanation', case
        when verdict <> 'unanswered' and jsonb_typeof(question->'explanation') = 'string' and length(btrim(question->>'explanation')) > 0
        then question->'explanation'
        else null
      end
    )));
  end loop;

  return jsonb_build_object(
    'autoEarnedPoints', auto_earned,
    'autoPossiblePoints', auto_possible,
    'totalPossiblePoints', total_possible,
    'hasWrittenResponse', has_written,
    'results', results
  );
end;
$$;

create or replace function train_e_private.save_assessment_grade(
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

  select scope.activity into activity
  from train_e_private.open_activity(p_course,p_level,p_activity) scope
  where scope.version_id = pinned and scope.activity->>'kind' <> 'lesson';
  if not found then
    raise exception 'Assessment is locked or unavailable' using errcode = '42501';
  end if;

  -- Retain only responses to published questions, using the shapes understood by the grader.
  select coalesce(jsonb_object_agg(a.key, a.value), '{}'::jsonb) into answers
  from jsonb_each(p_answers) a
  join lateral jsonb_array_elements(activity->'assessment'->'questions') q(item)
    on q.item->>'id' = a.key
  where case when q.item->>'type' in ('multiple_select', 'fill_in_the_blanks', 'matching') then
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

create or replace function public.student_quiz_attempts(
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
      and train_e_private.level_open(e.student_id,v.id,v.outline,p_level)
      and a.level_id = p_level and a.activity_id = p_activity
  )
  select a.id, a.submitted_at, a.grade
  from scoped a
  where p_before is null or
    (a.submitted_at, a.id) < (select b.submitted_at, b.id from scoped b where b.id = p_before)
  order by a.submitted_at desc, a.id desc
  limit 10;
$$;

commit;
