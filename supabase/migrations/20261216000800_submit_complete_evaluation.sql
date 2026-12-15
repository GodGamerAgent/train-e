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
    if p_submit and (
      exists (select from jsonb_array_elements(train_e_private.grade_questions(item->'assessment',saved_answers)->'results') r
        where r->>'status' = 'unanswered')
      or exists (select from jsonb_array_elements(item->'evaluation'->'coding') t
        where coalesce(btrim(saved_code->>(t->>'id')),'') = '')
    ) then raise exception 'Complete all questions before submitting' using errcode = '22023'; end if;
    update train_e_private.evaluation_attempts set answers = saved_answers,code = saved_code,revision = revision + 1
      where id = p_id returning * into work;
    if p_submit then perform train_e_private.submit_evaluation(work,item); end if;
  end if;
  select * into strict work from train_e_private.evaluation_attempts where id = p_id;
  return train_e_private.evaluation_view(work,item);
end;
$$;

commit;
