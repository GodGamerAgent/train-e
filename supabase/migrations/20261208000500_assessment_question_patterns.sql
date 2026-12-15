begin;

create or replace function train_e_private.validate_course_structure(outline jsonb, publishing boolean) returns void
language plpgsql immutable set search_path = ''
as $$
declare
  milestone jsonb;
  level jsonb;
  activity jsonb;
  block jsonb;
  question jsonb;
  parts jsonb;
  seen text[] := '{}';
begin
  if jsonb_typeof(outline) is distinct from 'array' or octet_length(outline::text) > 1000000 then
    raise exception 'Invalid course outline' using errcode = '22023';
  end if;
  if jsonb_array_length(outline) > 12 or (publishing and jsonb_array_length(outline) = 0) then
    raise exception 'Invalid milestone count' using errcode = '22023';
  end if;
  for milestone in select value from jsonb_array_elements(outline) loop
    if not train_e_private.valid_outline_node(milestone, seen)
      or jsonb_typeof(milestone->'levels') is distinct from 'array' then
      raise exception 'Invalid milestone' using errcode = '22023';
    end if;
    seen := array_append(seen, milestone->>'id');
    if jsonb_array_length(milestone->'levels') > 24
      or (publishing and jsonb_array_length(milestone->'levels') = 0) then
      raise exception 'Invalid level count' using errcode = '22023';
    end if;
    for level in select value from jsonb_array_elements(milestone->'levels') loop
      if not train_e_private.valid_outline_node(level, seen)
        or jsonb_typeof(level->'activities') is distinct from 'array' then
        raise exception 'Invalid level' using errcode = '22023';
      end if;
      seen := array_append(seen, level->>'id');
      if jsonb_array_length(level->'activities') > 24 then
        raise exception 'Invalid activity count' using errcode = '22023';
      end if;
      for activity in select value from jsonb_array_elements(level->'activities') loop
        if not train_e_private.valid_outline_node(activity, seen)
          or not coalesce(activity->>'kind' in ('lesson', 'quiz', 'problem_set', 'practice', 'assignment', 'test'), false)
          or jsonb_typeof(activity->'required') is distinct from 'boolean' then
          raise exception 'Invalid activity' using errcode = '22023';
        end if;
        seen := array_append(seen, activity->>'id');

        if activity ? 'blocks' and activity->'blocks' is not null then
          if jsonb_typeof(activity->'blocks') is distinct from 'array'
            or jsonb_array_length(activity->'blocks') > 80 then
            raise exception 'Invalid lesson blocks' using errcode = '22023';
          end if;
          for block in select value from jsonb_array_elements(activity->'blocks') loop
            if jsonb_typeof(block) is distinct from 'object'
              or not coalesce(block->>'type' in (
                'heading', 'text', 'list', 'image', 'callout', 'table', 'divider', 'code', 'markdown', 'html'
              ), false) then
              raise exception 'Invalid lesson block' using errcode = '22023';
            end if;
          end loop;
        end if;

        if activity ? 'assessment' and activity->'assessment' is not null then
          if jsonb_typeof(activity->'assessment') is distinct from 'object'
            or jsonb_typeof(activity->'assessment'->'questions') is distinct from 'array'
            or jsonb_array_length(activity->'assessment'->'questions') > 50 then
            raise exception 'Invalid assessment' using errcode = '22023';
          end if;
          for question in select value from jsonb_array_elements(activity->'assessment'->'questions') loop
            if jsonb_typeof(question) is distinct from 'object'
              or not coalesce(question->>'type' in (
                'multiple_choice', 'multiple_select', 'short_answer', 'written_response',
                'fill_in_the_blanks', 'matching'
              ), false) then
              raise exception 'Invalid assessment question' using errcode = '22023';
            end if;
            if question->>'type' = 'fill_in_the_blanks' then
              parts := question->'blankAnswers';
              if jsonb_typeof(parts) is distinct from 'array' then
                raise exception 'Invalid blanks' using errcode = '22023';
              end if;
              if jsonb_array_length(parts) not between 1 and 12 then
                raise exception 'Use between one and twelve blanks' using errcode = '22023';
              end if;
              if exists (select from jsonb_array_elements(parts) blank where
                case when jsonb_typeof(blank) is distinct from 'array' then true else
                  jsonb_array_length(blank) not between 1 and 20 or exists (
                    select from jsonb_array_elements(blank) answer
                    where jsonb_typeof(answer) is distinct from 'string' or length(answer #>> '{}') > 400
                  ) or (publishing and not exists (
                    select from jsonb_array_elements_text(blank) answer
                    where answer ~ '[^[:space:]]'
                  ))
                end
              ) then raise exception 'Add an accepted answer for every blank' using errcode = '22023'; end if;
            elsif question->>'type' = 'matching' then
              parts := question->'matchPairs';
              if jsonb_typeof(parts) is distinct from 'array' then
                raise exception 'Invalid matching pairs' using errcode = '22023';
              end if;
              if jsonb_array_length(parts) not between 2 and 12 then
                raise exception 'Use between two and twelve matching pairs' using errcode = '22023';
              end if;
              if exists (select from jsonb_array_elements(parts) pair where
                not coalesce(pair->>'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
                or not coalesce(pair->>'rightId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
                or jsonb_typeof(pair->'left') is distinct from 'string' or length(pair->>'left') > 400
                or jsonb_typeof(pair->'right') is distinct from 'string' or length(pair->>'right') > 400
                or (publishing and (pair->>'left' !~ '[^[:space:]]' or pair->>'right' !~ '[^[:space:]]'))
              ) or exists (
                select 1 from jsonb_array_elements(parts) pair
                cross join lateral (values (pair->>'id'), (pair->>'rightId')) ids(id)
                group by id having count(*) > 1
              ) or (publishing and exists (
                select 1 from jsonb_array_elements(parts) pair
                group by lower(btrim(pair->>'right')) having count(*) > 1
              )) then raise exception 'Enter each item and a unique match' using errcode = '22023'; end if;
            end if;
          end loop;
        end if;
      end loop;
    end loop;
  end loop;
end;
$$;

create or replace function train_e_private.student_safe_assessment(assessment jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(assessment) = 'object' then jsonb_strip_nulls(jsonb_build_object(
    'instructions', assessment->'instructions',
    'questions', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', q->'id', 'type', q->'type', 'prompt', q->'prompt', 'points', q->'points',
      'options', case when jsonb_typeof(q->'options') = 'array' then (
        select jsonb_agg(jsonb_build_object('id', o->'id', 'text', o->'text') order by op)
        from jsonb_array_elements(q->'options') with ordinality options(o, op)
      ) end,
      'blankCount', case when q->>'type' = 'fill_in_the_blanks' then jsonb_array_length(q->'blankAnswers') end,
      'matchPrompts', case when q->>'type' = 'matching' then (
        select jsonb_agg(jsonb_build_object('id', pair->'id', 'text', pair->'left') order by ordinal)
        from jsonb_array_elements(q->'matchPairs') with ordinality pairs(pair, ordinal)
      ) end,
      'matchChoices', case when q->>'type' = 'matching' then (
        select jsonb_agg(jsonb_build_object('id', pair->'rightId', 'text', pair->'right')
          order by lower(pair->>'right'), pair->>'rightId')
        from jsonb_array_elements(q->'matchPairs') pair
      ) end,
      'hasHint', case when nullif(btrim(q->>'hint'), '') is not null then true end,
      'hintXpCost', case when nullif(btrim(q->>'hint'), '') is not null then train_e_private.hint_cost(q) end
    )) order by pos) from jsonb_array_elements(assessment->'questions') with ordinality questions(q,pos)), '[]'::jsonb)
  )) end;
$$;

create or replace function train_e_private.student_grade_activity(
  p_course uuid, p_level uuid, p_activity uuid, p_answers jsonb
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  pinned uuid;
  snapshot public.course_versions%rowtype;
  first_level jsonb;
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

  select course_version_id into pinned from public.enrollments
  where student_id = auth.uid() and course_id = p_course and train_e_private.has_role('student');
  if not found or pinned is null then
    raise exception 'Course access required' using errcode = '42501';
  end if;

  select * into snapshot from public.course_versions where id = pinned;
  first_level := snapshot.outline->0->'levels'->0;
  if first_level is null or first_level->>'id' is distinct from p_level::text then
    raise exception 'Level is locked or unavailable' using errcode = '42501';
  end if;

  select a into target_activity
  from jsonb_array_elements(coalesce(first_level->'activities', '[]'::jsonb)) a
  where a->>'id' = p_activity::text
  limit 1;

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

commit;
