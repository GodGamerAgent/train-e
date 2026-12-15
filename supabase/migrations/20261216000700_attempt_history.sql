begin;

create or replace function train_e_private.evaluation_view(attempt train_e_private.evaluation_attempts,item jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',attempt.id,'serverNow',clock_timestamp(),'cycle',attempt.cycle,'state',attempt.state,'revision',attempt.revision,'deadline',attempt.deadline,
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

create or replace function public.evaluation_history(p_course uuid,p_level uuid,p_activity uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare scope record;
begin
  select * into scope from train_e_private.open_activity(p_course,p_level,p_activity);
  if not found or not scope.activity ? 'evaluation' then raise exception 'Activity unavailable' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(train_e_private.evaluation_view(a,scope.activity) order by a.started_at desc)
    from (select * from train_e_private.evaluation_attempts w
      where (w.student_id,w.version_id,w.activity_id) = (auth.uid(),scope.version_id,p_activity)
      order by w.started_at desc limit 30) a),'[]'::jsonb);
end;
$$;

create or replace function train_e_private.finish_evaluation(p_id uuid) returns void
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
  if passed and work.cycle = train_e_private.activity_cycle(work.student_id,work.version_id,work.activity_id) and not exists (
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

create or replace function train_e_private.assignment_history(student uuid,version uuid,activity uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) - 'student_id' - 'version_id' - 'reviewer' order by s.submitted_at desc),'[]'::jsonb)
  from (select * from train_e_private.assignment_submissions a
        where (a.student_id,a.version_id,a.activity_id) = (student,version,activity)
        order by a.submitted_at desc limit 30) s;
$$;

create or replace function train_e_private.record_coding_job_xp(p_job train_e_private.coding_jobs)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  awarded_xp integer;
  deduction integer;
  v_course_id uuid;
  v_course_title text;
  v_activity_title text;
begin
  if p_job.evaluation_id is not null or p_job.cycle <> train_e_private.activity_cycle(p_job.student_id,p_job.version_id,p_job.activity_id) or p_job.mode <> 'submit' or not p_job.first_submission or p_job.verdict <> 'accepted' then
    return;
  end if;

  deduction := least(greatest(0, p_job.xp), greatest(0, p_job.hint_cost));
  awarded_xp := greatest(0, p_job.xp - deduction);
  if awarded_xp <= 0 then
    return;
  end if;

  select v.course_id, v.title, train_e_private.version_activity_title(v.outline, p_job.activity_id)
  into v_course_id, v_course_title, v_activity_title
  from public.course_versions v
  where v.id = p_job.version_id;

  if v_course_id is null then
    return;
  end if;

  perform train_e_private.record_xp_award(
    p_job.student_id,
    v_course_id,
    p_job.version_id,
    p_job.level_id,
    p_job.activity_id,
    'activity',
    'coding',
    p_job.id,
    v_course_title,
    v_activity_title,
    awarded_xp,
    deduction,
    clock_timestamp()
  );
end;
$$;
create or replace function train_e_private.activity_status(student uuid,version uuid,item jsonb) returns text
language sql stable set search_path = '' as $$
  select case
    when train_e_private.activity_complete(student,version,item) then 'complete'
    when item ? 'manual' then coalesce((select case a.status
      when 'pending' then 'review' when 'changes_requested' then 'changes' else 'missing' end
      from train_e_private.assignment_submissions a
      where (a.student_id,a.version_id,a.activity_id) = (student,version,(item->>'id')::uuid)
        and a.cycle = train_e_private.activity_cycle(student,version,a.activity_id)
      order by a.submitted_at desc limit 1),'missing')
    when item ? 'evaluation' then coalesce((select case a.state when 'working' then 'working'
      when 'grading' then 'grading' when 'failed' then 'retry' else 'missing' end
      from train_e_private.evaluation_attempts a
      where (a.student_id,a.version_id,a.activity_id) = (student,version,(item->>'id')::uuid)
        and a.cycle = train_e_private.activity_cycle(student,version,a.activity_id)
      order by a.started_at desc limit 1),'missing')
    when item->>'kind' = 'coding' and exists (select from train_e_private.coding_jobs j
      where (j.student_id,j.version_id,j.activity_id) = (student,version,(item->>'id')::uuid)
        and j.cycle = train_e_private.activity_cycle(student,version,j.activity_id) and j.evaluation_id is null and j.mode = 'submit' and j.verdict = 'pending') then 'grading'
    else 'missing'
  end;
$$;

commit;
