begin;

create or replace function public.save_evaluation(p_id uuid,p_revision integer,p_answers jsonb,p_code jsonb,p_submit boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  work train_e_private.evaluation_attempts%rowtype;
  course uuid;
  item jsonb;
  saved_answers jsonb;
  saved_code jsonb;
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
    select coalesce(jsonb_object_agg(response.key,response.value),'{}'::jsonb) into saved_answers
    from jsonb_each(p_answers) response join lateral jsonb_array_elements(item->'assessment'->'questions') q on q->>'id' = response.key;
    select coalesce(jsonb_object_agg(response.key,response.value),'{}'::jsonb) into saved_code
    from jsonb_each(p_code) response join lateral jsonb_array_elements(item->'evaluation'->'coding') t on t->>'id' = response.key
    where jsonb_typeof(response.value) = 'string' and length(response.value #>> '{}') <= 12000;
    update train_e_private.evaluation_attempts set answers = saved_answers,code = saved_code,revision = revision + 1
      where id = p_id returning * into work;
    if p_submit then perform train_e_private.submit_evaluation(work,item); end if;
  end if;
  select * into strict work from train_e_private.evaluation_attempts where id = p_id;
  return train_e_private.evaluation_view(work,item);
end;
$$;

create or replace function public.student_assessment_hint(
  p_course uuid, p_level uuid, p_activity uuid, p_question uuid
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  item jsonb;
  hint text;
begin
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id, activity into pinned, item from train_e_private.open_activity(p_course, p_level, p_activity);
  if item ? 'evaluation' then raise exception 'Hint unavailable' using errcode = '42501'; end if;
  select nullif(btrim(q->>'hint'), '') into hint
  from jsonb_array_elements(item->'assessment'->'questions') q where q->>'id' = p_question::text;
  if item->>'kind' = 'coding' and p_question = p_activity then
    hint := nullif(btrim(item->'coding'->>'hint'), '');
  end if;
  if hint is null then
    raise exception 'Hint unavailable' using errcode = '42501';
  end if;
  if not exists (
    select from public.quiz_attempts
    where student_id = auth.uid() and course_version_id = pinned and activity_id = p_activity
  ) and not exists (
    select from train_e_private.coding_jobs
    where student_id = auth.uid() and version_id = pinned and activity_id = p_activity and first_submission
  ) then
    insert into train_e_private.assessment_hints values (auth.uid(), pinned, p_activity, p_question)
    on conflict do nothing;
  end if;
  return hint;
end;
$$;

create function train_e_private.activity_status(student uuid,version uuid,item jsonb) returns text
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
        and j.evaluation_id is null and j.mode = 'submit' and j.verdict = 'pending') then 'grading'
    else 'missing'
  end;
$$;

create or replace function train_e_private.student_level_activities(items jsonb,opened boolean,student uuid,version uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(s || jsonb_build_object('completed',train_e_private.activity_complete(student,version,a))
    || case when opened then jsonb_build_object('progress',train_e_private.activity_status(student,version,a)) else '{}'::jsonb end
    || case when opened and a ? 'evaluation' then jsonb_build_object('evaluation',train_e_private.evaluation_safe(a))
    else '{}'::jsonb end order by pos),'[]'::jsonb)
  from jsonb_array_elements(items) with ordinality original(a,pos)
  join jsonb_array_elements(train_e_private.student_level_activities_before_evaluations(items,opened,student,version))
    with ordinality safe(s,sp) on sp = pos;
$$;

commit;
