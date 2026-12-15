begin;

create function train_e_private.grade_questions(assessment jsonb,p_answers jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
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

  for question in select value from jsonb_array_elements(coalesce(assessment->'questions', '[]'::jsonb)) loop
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

create or replace function train_e_private.student_grade_activity(p_course uuid,p_level uuid,p_activity uuid,p_answers jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  item jsonb;
begin
  select activity into item from train_e_private.open_activity(p_course,p_level,p_activity);
  if not found or item->>'kind' = 'lesson' or item ? 'evaluation' then
    raise exception 'Assessment activity not found' using errcode = '22023';
  end if;
  return train_e_private.grade_questions(item->'assessment',p_answers);
end;
$$;

create table train_e_private.evaluation_attempts (
  id uuid primary key,
  student_id uuid not null references public.members(id) on delete cascade,
  version_id uuid not null references public.course_versions(id) on delete cascade,
  level_id uuid not null,
  activity_id uuid not null,
  cycle integer not null,
  started_at timestamptz not null default clock_timestamp(),
  deadline timestamptz,
  submitted_at timestamptz,
  state text not null default 'working' check (state in ('working','grading','passed','failed','unavailable')),
  revision integer not null default 0,
  answers jsonb not null default '{}'::jsonb,
  code jsonb not null default '{}'::jsonb,
  quiz_grade jsonb,
  score integer,
  possible integer,
  xp integer not null default 0
);
create unique index evaluation_working_idx on train_e_private.evaluation_attempts
  (student_id,version_id,activity_id,cycle) where state in ('working','grading');
create index evaluation_attempts_history_idx on train_e_private.evaluation_attempts
  (student_id,version_id,activity_id,cycle,started_at desc);
create index evaluation_due_idx on train_e_private.evaluation_attempts(deadline) where state = 'working';

alter table train_e_private.coding_jobs add column evaluation_id uuid
  references train_e_private.evaluation_attempts(id) on delete cascade;
create unique index evaluation_coding_jobs_idx on train_e_private.coding_jobs(evaluation_id,activity_id,mode) where mode = 'submit';

alter function train_e_private.validate_outline(jsonb,boolean) rename to validate_outline_before_evaluations;
create function train_e_private.validate_outline(outline jsonb,publishing boolean)
returns void language plpgsql set search_path = '' as $$
declare
  entry record;
  controls jsonb;
  tasks jsonb;
  template_milestone uuid;
  template_level uuid;
begin
  perform train_e_private.validate_outline_before_evaluations(outline,publishing);
  for entry in select a as item,l.milestone_id,l.level_id
    from train_e_private.course_levels(outline) l
    cross join lateral jsonb_array_elements(l.level_data->'activities') a where a ? 'evaluation'
  loop
    controls := entry.item->'evaluation';
    tasks := controls->'coding';
    if entry.item->>'kind' not in ('assignment','test') or entry.item ? 'manual'
      or jsonb_typeof(controls) is distinct from 'object'
      or not coalesce(controls->>'xp' ~ '^(1000|[0-9]{1,3})$',false)
      or not coalesce(controls->>'passPercent' ~ '^(100|[1-9][0-9]?)$',false)
      or jsonb_typeof(tasks) is distinct from 'array'
      or jsonb_typeof(controls->'sampleRuns') is distinct from 'boolean'
      or not coalesce(controls->>'release' in ('immediate','score','scheduled'),false)
      or (controls->>'release' = 'scheduled' and
        (nullif(controls->>'releaseAt','') is null or not isfinite((controls->>'releaseAt')::timestamptz)))
      or (entry.item->>'kind' = 'test' and (
        not coalesce(controls->>'attemptLimit' ~ '^([1-9]|10)$',false)
        or not coalesce(controls->>'durationMinutes' ~ '^([1-9]|[1-9][0-9]|1[0-7][0-9]|180)$',false)))
      then raise exception 'Invalid assignment or test settings' using errcode = '22023'; end if;
    if jsonb_array_length(tasks) > 8 or exists (select from jsonb_array_elements(tasks) t
      where t->>'kind' is distinct from 'coding' or not coalesce(t->>'points' ~ '^(1000|[1-9][0-9]{0,2})$',false))
      or exists (select from jsonb_array_elements(coalesce(entry.item->'assessment'->'questions','[]'::jsonb)) q
      where q->>'type' = 'written_response')
      or (publishing and jsonb_array_length(tasks) + jsonb_array_length(coalesce(entry.item->'assessment'->'questions','[]'::jsonb)) = 0)
      then raise exception 'Add automatically graded questions or coding tasks' using errcode = '22023'; end if;
    if jsonb_array_length(tasks) > 0 then
      template_milestone := gen_random_uuid();
      template_level := gen_random_uuid();
      perform train_e_private.validate_outline_before_evaluations(jsonb_build_array(jsonb_build_object(
        'id',template_milestone,'title','Evaluation','levels',jsonb_build_array(jsonb_build_object(
          'id',template_level,'title','Evaluation','activities',tasks)))),publishing);
    end if;
  end loop;
end;
$$;

create function train_e_private.evaluation_item(version uuid,level uuid,activity uuid)
returns jsonb language sql stable set search_path = '' as $$
  select a from public.course_versions v cross join lateral train_e_private.course_levels(v.outline) l
  cross join lateral jsonb_array_elements(l.level_data->'activities') a
  where v.id = version and l.level_id = level and a->>'id' = activity::text;
$$;

create function train_e_private.evaluation_view(attempt train_e_private.evaluation_attempts,item jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',attempt.id,'serverNow',clock_timestamp(),'state',attempt.state,'revision',attempt.revision,'deadline',attempt.deadline,
    'submittedAt',attempt.submitted_at,'answers',attempt.answers,'code',attempt.code,
    'score',attempt.score,'possible',attempt.possible,'xp',attempt.xp,
    'grade',case when item->'evaluation'->>'release' = 'immediate' or (
      item->'evaluation'->>'release' = 'scheduled' and (item->'evaluation'->>'releaseAt')::timestamptz <= now())
      then case when attempt.state in ('passed','failed','unavailable') then attempt.quiz_grade end end,
    'sampleResults',case when attempt.state = 'working' and item->'evaluation'->>'sampleRuns' = 'true' then (
      select jsonb_object_agg(j.activity_id,jsonb_build_object('verdict',j.verdict,'cases',j.sample_results))
      from (select distinct on (activity_id) activity_id,verdict,sample_results
        from train_e_private.coding_jobs where evaluation_id = attempt.id and mode = 'samples'
        order by activity_id,requested_at desc) j
    ) end,
    'codingResults',case when attempt.state in ('passed','failed','unavailable') and (
      item->'evaluation'->>'release' = 'immediate' or (item->'evaluation'->>'release' = 'scheduled'
        and (item->'evaluation'->>'releaseAt')::timestamptz <= now()))
      then (select jsonb_object_agg(j.activity_id,j.verdict) from train_e_private.coding_jobs j
        where j.evaluation_id = attempt.id and j.mode = 'submit') end
  ));
$$;

alter function train_e_private.activity_complete(uuid,uuid,jsonb) rename to activity_complete_before_evaluations;
create function train_e_private.activity_complete(student uuid,version uuid,item jsonb)
returns boolean language sql stable set search_path = '' as $$
  select case when item ? 'evaluation' then exists (
    select from train_e_private.evaluation_attempts a
    where (a.student_id,a.version_id,a.activity_id) = (student,version,(item->>'id')::uuid)
      and a.cycle = train_e_private.activity_cycle(student,version,a.activity_id) and a.state = 'passed'
  ) else train_e_private.activity_complete_before_evaluations(student,version,item) end;
$$;

create or replace function train_e_private.level_complete(student uuid,version uuid,level_data jsonb)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select from jsonb_array_elements(level_data->'activities') a
    where a->>'required' = 'true' and not train_e_private.activity_complete(student,version,a)
  );
$$;

create function train_e_private.evaluation_safe(item jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select ((item->'evaluation') - 'coding') || jsonb_build_object('coding',coalesce((
    select jsonb_agg((train_e_private.student_safe_activities(jsonb_build_array(t),true)->0) || jsonb_build_object('points',t->'points')
      order by pos)
    from jsonb_array_elements(item->'evaluation'->'coding') with ordinality items(t,pos)
  ),'[]'::jsonb));
$$;

alter function train_e_private.student_level_activities(jsonb,boolean,uuid,uuid) rename to student_level_activities_before_evaluations;
create function train_e_private.student_level_activities(items jsonb,opened boolean,student uuid,version uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(s || jsonb_build_object('completed',train_e_private.activity_complete(student,version,a))
    || case when opened and a ? 'evaluation' then jsonb_build_object('evaluation',train_e_private.evaluation_safe(a))
    else '{}'::jsonb end order by pos),'[]'::jsonb)
  from jsonb_array_elements(items) with ordinality original(a,pos)
  join jsonb_array_elements(train_e_private.student_level_activities_before_evaluations(items,opened,student,version))
    with ordinality safe(s,sp) on sp = pos;
$$;

create function train_e_private.finish_evaluation(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  work train_e_private.evaluation_attempts%rowtype;
  item jsonb;
  snapshot public.course_versions%rowtype;
  earned integer;
  available integer;
  unavailable boolean;
  passed boolean;
  awarded integer := 0;
begin
  select * into work from train_e_private.evaluation_attempts where id = p_id and state = 'grading' for update;
  if not found or exists (select from train_e_private.coding_jobs where evaluation_id = p_id and mode = 'submit' and verdict = 'pending')
    then return; end if;
  select * into strict snapshot from public.course_versions where id = work.version_id;
  item := train_e_private.evaluation_item(work.version_id,work.level_id,work.activity_id);
  select coalesce(sum((t->>'points')::integer),0),coalesce(sum((t->>'points')::integer) filter (where j.verdict = 'accepted'),0),
    coalesce(bool_or(j.verdict = 'judge_unavailable'),false)
    into available,earned,unavailable
  from jsonb_array_elements(item->'evaluation'->'coding') t
  left join train_e_private.coding_jobs j on j.evaluation_id = p_id and j.mode = 'submit' and j.activity_id::text = t->>'id';
  available := available + (work.quiz_grade->>'autoPossiblePoints')::integer;
  earned := earned + (work.quiz_grade->>'autoEarnedPoints')::integer;
  passed := not unavailable and available > 0 and earned * 100 >= available * (item->'evaluation'->>'passPercent')::integer;
  if passed and not exists (
    select from train_e_private.evaluation_attempts a where a.id <> work.id and a.student_id = work.student_id
      and a.version_id = work.version_id and a.activity_id = work.activity_id and a.submitted_at < work.submitted_at
      and a.state in ('passed','failed')
  ) and train_e_private.record_xp_award(work.student_id,snapshot.course_id,work.version_id,work.level_id,
    work.activity_id,'activity',item->>'kind',work.id,snapshot.title,item->>'title',(item->'evaluation'->>'xp')::integer)
    then awarded := (item->'evaluation'->>'xp')::integer; end if;
  update train_e_private.evaluation_attempts set state = case when unavailable then 'unavailable' when passed then 'passed' else 'failed' end,
    score = case when not unavailable then earned end,possible = available,xp = awarded where id = p_id;
end;
$$;

create function train_e_private.submit_evaluation(work train_e_private.evaluation_attempts,item jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  update train_e_private.evaluation_attempts set state = 'grading',submitted_at = clock_timestamp(),revision = revision + 1,
    quiz_grade = train_e_private.grade_questions(item->'assessment',work.answers) where id = work.id and state = 'working';
  if not found then return; end if;
  insert into train_e_private.coding_jobs
    (student_id,version_id,level_id,activity_id,mode,code,first_submission,hint_cost,xp,language_id,evaluation_id)
  select work.student_id,work.version_id,work.level_id,(t->>'id')::uuid,'submit',work.code->>(t->>'id'),false,0,0,63,work.id
  from jsonb_array_elements(item->'evaluation'->'coding') t
  where coalesce(btrim(work.code->>(t->>'id')),'') <> '';
  perform train_e_private.finish_evaluation(work.id);
end;
$$;

create function public.evaluation_history(p_course uuid,p_level uuid,p_activity uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare scope record;
begin
  select * into scope from train_e_private.open_activity(p_course,p_level,p_activity);
  if not found or not scope.activity ? 'evaluation' then raise exception 'Activity unavailable' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(train_e_private.evaluation_view(a,scope.activity) order by a.started_at desc)
    from (select * from train_e_private.evaluation_attempts w
      where (w.student_id,w.version_id,w.activity_id) = (auth.uid(),scope.version_id,p_activity)
      and w.cycle = train_e_private.activity_cycle(auth.uid(),scope.version_id,p_activity)
      order by w.started_at desc limit 30) a),'[]'::jsonb);
end;
$$;

create function public.start_evaluation(p_course uuid,p_level uuid,p_activity uuid,p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope record;
  work train_e_private.evaluation_attempts%rowtype;
  cycle_number integer;
  cutoff timestamptz;
begin
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select * into scope from train_e_private.open_activity(p_course,p_level,p_activity);
  if not found or not scope.activity ? 'evaluation' or p_id is null then raise exception 'Activity unavailable' using errcode = '42501'; end if;
  cycle_number := train_e_private.activity_cycle(auth.uid(),scope.version_id,p_activity);
  select * into work from train_e_private.evaluation_attempts a
    where (a.student_id,a.version_id,a.activity_id,a.cycle) = (auth.uid(),scope.version_id,p_activity,cycle_number)
      and (a.state in ('working','grading') or a.id = p_id) order by a.started_at desc limit 1;
  if found then return train_e_private.evaluation_view(work,scope.activity); end if;
  if scope.activity->>'kind' = 'test' then
    if (select count(*) from train_e_private.evaluation_attempts a
      where (a.student_id,a.version_id,a.activity_id,a.cycle) = (auth.uid(),scope.version_id,p_activity,cycle_number)
        and a.state <> 'unavailable') >= (scope.activity->'evaluation'->>'attemptLimit')::integer
      then raise exception 'Attempt limit reached' using errcode = '22023'; end if;
    cutoff := clock_timestamp() + make_interval(mins => (scope.activity->'evaluation'->>'durationMinutes')::integer);
  end if;
  insert into train_e_private.evaluation_attempts(id,student_id,version_id,level_id,activity_id,cycle,deadline)
    values (p_id,auth.uid(),scope.version_id,p_level,p_activity,cycle_number,cutoff) returning * into work;
  return train_e_private.evaluation_view(work,scope.activity);
end;
$$;

create function public.save_evaluation(p_id uuid,p_revision integer,p_answers jsonb,p_code jsonb,p_submit boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  work train_e_private.evaluation_attempts%rowtype;
  course uuid;
  item jsonb;
  answers jsonb;
  code jsonb;
begin
  select v.course_id into course from train_e_private.evaluation_attempts a join public.course_versions v on v.id = a.version_id
    where a.id = p_id and a.student_id = auth.uid();
  perform from public.enrollments where student_id = auth.uid() and course_id = course for update;
  select * into work from train_e_private.evaluation_attempts where id = p_id and student_id = auth.uid() for update;
  select activity into item from train_e_private.open_activity(course,work.level_id,work.activity_id) where version_id = work.version_id;
  if not found or work.cycle <> train_e_private.activity_cycle(work.student_id,work.version_id,work.activity_id)
    then raise exception 'Attempt unavailable' using errcode = '42501'; end if;
  if work.state <> 'working' then return train_e_private.evaluation_view(work,item); end if;
  if work.deadline <= clock_timestamp() then
    perform train_e_private.submit_evaluation(work,item);
  else
    if p_revision is distinct from work.revision then raise exception 'Work changed in another tab' using errcode = '40001'; end if;
    if jsonb_typeof(p_answers) is distinct from 'object' or octet_length(p_answers::text) > 250000
      or jsonb_typeof(p_code) is distinct from 'object' or octet_length(p_code::text) > 120000
      then raise exception 'Invalid saved work' using errcode = '22023'; end if;
    select coalesce(jsonb_object_agg(response.key,response.value),'{}'::jsonb) into answers
    from jsonb_each(p_answers) response join lateral jsonb_array_elements(item->'assessment'->'questions') q on q->>'id' = response.key;
    select coalesce(jsonb_object_agg(response.key,response.value),'{}'::jsonb) into code
    from jsonb_each(p_code) response join lateral jsonb_array_elements(item->'evaluation'->'coding') t on t->>'id' = response.key
    where jsonb_typeof(response.value) = 'string' and length(response.value #>> '{}') <= 12000;
    update train_e_private.evaluation_attempts set answers = save_evaluation.answers,code = save_evaluation.code,revision = revision + 1
      where id = p_id returning * into work;
    if p_submit then perform train_e_private.submit_evaluation(work,item); end if;
  end if;
  select * into strict work from train_e_private.evaluation_attempts where id = p_id;
  return train_e_private.evaluation_view(work,item);
end;
$$;

create function public.submit_due_evaluation() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  work train_e_private.evaluation_attempts%rowtype;
begin
  select * into work from train_e_private.evaluation_attempts
    where state = 'working' and deadline <= clock_timestamp() order by deadline for update skip locked limit 1;
  if not found then return false; end if;
  perform train_e_private.submit_evaluation(work,train_e_private.evaluation_item(work.version_id,work.level_id,work.activity_id));
  return true;
end;
$$;

create function train_e_private.reconcile_evaluation_coding() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform train_e_private.finish_evaluation(new.evaluation_id);
  return new;
end;
$$;
create trigger reconcile_evaluation_coding after update of verdict on train_e_private.coding_jobs
for each row when (new.evaluation_id is not null and new.mode = 'submit' and new.verdict is distinct from old.verdict)
execute function train_e_private.reconcile_evaluation_coding();

revoke all on function public.evaluation_history(uuid,uuid,uuid),public.start_evaluation(uuid,uuid,uuid,uuid),
  public.save_evaluation(uuid,integer,jsonb,jsonb,boolean),public.submit_due_evaluation() from public,anon,authenticated;
grant execute on function public.evaluation_history(uuid,uuid,uuid),public.start_evaluation(uuid,uuid,uuid,uuid),
  public.save_evaluation(uuid,integer,jsonb,jsonb,boolean) to authenticated;
grant execute on function public.submit_due_evaluation() to service_role;
create or replace function public.claim_coding_job() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  job train_e_private.coding_jobs%rowtype;
  cases jsonb;
  driver text;
  items jsonb;
begin
  update train_e_private.coding_jobs set verdict = 'judge_unavailable'
    where verdict = 'pending' and tries >= 3 and lease_until < now();
  select * into job from train_e_private.coding_jobs
    where verdict = 'pending' and (lease_until is null or lease_until < now())
    order by requested_at for update skip locked limit 1;
  if not found then return null; end if;
  update train_e_private.coding_jobs set lease = gen_random_uuid(), lease_until = now() + interval '30 seconds', tries = tries + 1
    where id = job.id returning * into job;
  if job.evaluation_id is null then
    select l.level_data->'activities' into items from public.course_versions v
      cross join lateral train_e_private.course_levels(v.outline) l where v.id = job.version_id and l.level_id = job.level_id;
  else
    select train_e_private.evaluation_item(e.version_id,e.level_id,e.activity_id)->'evaluation'->'coding' into items
      from train_e_private.evaluation_attempts e where e.id = job.evaluation_id;
  end if;
  select (select jsonb_agg(jsonb_build_object('input',i->'input','expectedOutput',i->'output','isHidden',hidden)
    order by hidden,pos)
    from (
      select i,pos,false as hidden from jsonb_array_elements(a->'coding'->'samples') with ordinality samples(i,pos)
      union all
      select i,pos,true as hidden from jsonb_array_elements(a->'coding'->'hidden') with ordinality tests(i,pos)
        where job.mode = 'submit'
    ) inputs),
    case when job.language_id = 63 then nullif(a->'coding'->>'driverCode', '') end
    into cases, driver
  from jsonb_array_elements(items) a where a->>'id' = job.activity_id::text;
  return jsonb_build_object('id',job.id,'lease',job.lease,'code',job.code,'mode',job.mode,'cases',cases,'languageId',job.language_id,'driverCode',driver);
end;
$$;

create function public.run_evaluation_samples(p_id uuid,p_coding uuid,p_source text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  work train_e_private.evaluation_attempts%rowtype;
  course uuid;
  item jsonb;
begin
  select v.course_id into course from train_e_private.evaluation_attempts a join public.course_versions v on v.id = a.version_id
    where a.id = p_id and a.student_id = auth.uid();
  perform from public.enrollments where student_id = auth.uid() and course_id = course for update;
  select * into work from train_e_private.evaluation_attempts where id = p_id and student_id = auth.uid() for update;
  select activity into item from train_e_private.open_activity(course,work.level_id,work.activity_id) where version_id = work.version_id;
  if not found or work.state <> 'working' or work.deadline <= clock_timestamp()
    or work.cycle <> train_e_private.activity_cycle(work.student_id,work.version_id,work.activity_id)
    or item->'evaluation'->>'sampleRuns' is distinct from 'true'
    or not exists (select from jsonb_array_elements(item->'evaluation'->'coding') t where t->>'id' = p_coding::text)
    or coalesce(length(p_source),12001) > 12000 or btrim(p_source) = ''
    then raise exception 'Sample run unavailable' using errcode = '42501'; end if;
  if exists (select from train_e_private.coding_jobs where evaluation_id = p_id and activity_id = p_coding
      and mode = 'samples' and verdict = 'pending') then return; end if;
  insert into train_e_private.coding_jobs
    (student_id,version_id,level_id,activity_id,mode,code,first_submission,hint_cost,xp,language_id,evaluation_id)
    values (work.student_id,work.version_id,work.level_id,p_coding,'samples',p_source,false,0,0,63,p_id);
end;
$$;
revoke all on function public.run_evaluation_samples(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.run_evaluation_samples(uuid,uuid,text) to authenticated;

commit;
