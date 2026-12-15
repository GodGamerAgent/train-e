begin;

create or replace function train_e_private.validate_outline(outline jsonb, publishing boolean) returns void
language plpgsql immutable set search_path = ''
as $$
declare
  milestone jsonb;
  level jsonb;
  activity jsonb;
  block jsonb;
  question jsonb;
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
                'multiple_choice', 'multiple_select', 'short_answer', 'written_response'
              ), false) then
              raise exception 'Invalid assessment question' using errcode = '22023';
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
  select case
    when assessment is null or jsonb_typeof(assessment) <> 'object' then null
    else jsonb_strip_nulls(jsonb_build_object(
      'instructions', case when jsonb_typeof(assessment->'instructions') = 'string' then assessment->'instructions' else null end,
      'questions', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', q->>'id',
          'type', q->>'type',
          'prompt', q->>'prompt',
          'points', coalesce((q->>'points')::integer, 1),
          'options', case when jsonb_typeof(q->'options') = 'array' then (
            select coalesce(jsonb_agg(jsonb_build_object('id', o->>'id', 'text', o->>'text') order by o_pos), '[]'::jsonb)
            from jsonb_array_elements(q->'options') with ordinality opts(o, o_pos)
          ) else null end,
          'hint', case when jsonb_typeof(q->'hint') = 'string' and length(btrim(q->>'hint')) > 0 then q->'hint' else null end
        )) order by q_pos)
        from jsonb_array_elements(coalesce(assessment->'questions', '[]'::jsonb)) with ordinality qs(q, q_pos)
      ), '[]'::jsonb)
    ))
  end;
$$;

create or replace function train_e_private.student_safe_activities(activities jsonb, include_content boolean) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(
      case
        when include_content then jsonb_strip_nulls(jsonb_build_object(
          'id', a->>'id',
          'title', a->>'title',
          'kind', a->>'kind',
          'required', a->'required',
          'blocks', case when a->>'kind' = 'lesson' and jsonb_typeof(a->'blocks') = 'array' then a->'blocks' else null end,
          'assessment', case when a->>'kind' <> 'lesson' then train_e_private.student_safe_assessment(a->'assessment') else null end
        ))
        else jsonb_build_object(
          'id', a->>'id',
          'title', a->>'title',
          'kind', a->>'kind',
          'required', a->'required'
        )
      end
      order by position
    )
    from jsonb_array_elements(coalesce(activities, '[]'::jsonb)) with ordinality x(a, position)
  ), '[]'::jsonb);
$$;

revoke all on function train_e_private.student_safe_assessment(jsonb), train_e_private.student_safe_activities(jsonb, boolean) from public, anon, authenticated;

create or replace function public.student_course(p_course uuid, p_level text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  pinned uuid;
  snapshot public.course_versions%rowtype;
  first_level jsonb;
  map jsonb;
begin
  select course_version_id into pinned from public.enrollments
  where student_id = auth.uid() and course_id = p_course and train_e_private.has_role('student');
  if not found then return null; end if;
  if pinned is null then
    if p_level is not null then return null; end if;
    return jsonb_build_object('version', null);
  end if;
  select * into snapshot from public.course_versions where id = pinned;
  first_level := snapshot.outline->0->'levels'->0;
  if p_level is not null then
    if first_level->>'id' is distinct from p_level then return null; end if;
    return jsonb_build_object(
      'title', first_level->>'title', 'courseTitle', snapshot.title, 'version', snapshot.number,
      'activities', train_e_private.student_safe_activities(first_level->'activities', true)
    );
  end if;
  select jsonb_agg(jsonb_build_object(
    'id', m->>'id', 'title', m->>'title',
    'levels', (
      select jsonb_agg(jsonb_build_object(
        'id', l->>'id',
        'title', l->>'title',
        'open', m_pos = 1 and l_pos = 1,
        'activities', train_e_private.student_safe_activities(l->'activities', m_pos = 1 and l_pos = 1)
      ) order by l_pos)
      from jsonb_array_elements(m->'levels') with ordinality levels(l, l_pos)
    )
  ) order by m_pos) into map
  from jsonb_array_elements(snapshot.outline) with ordinality milestones(m, m_pos);
  return jsonb_build_object('title', snapshot.title, 'version', snapshot.number, 'milestones', map);
end;
$$;

create or replace function public.student_grade_activity(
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

revoke all on function public.student_grade_activity(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.student_grade_activity(uuid, uuid, uuid, jsonb) to authenticated;

commit;
