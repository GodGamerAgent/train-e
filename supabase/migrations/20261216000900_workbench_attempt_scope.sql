begin;

create or replace function public.student_coding_runs(p_course uuid,p_level uuid,p_activity uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(train_e_private.coding_job_view(q.job) order by q.requested_at desc),'[]'::jsonb)
  from (
    select j as job,j.requested_at from train_e_private.open_activity(p_course,p_level,p_activity) scope
    join train_e_private.coding_jobs j on j.student_id = auth.uid() and j.version_id = scope.version_id
      and j.level_id = p_level and j.activity_id = p_activity and j.evaluation_id is null
      and (j.verdict <> 'pending' or j.cycle = train_e_private.activity_cycle(j.student_id,j.version_id,j.activity_id))
    order by j.first_submission desc,j.requested_at desc limit 20
  ) q;
$$;

create or replace function public.student_enqueue_code(p_course uuid,p_level uuid,p_activity uuid,p_code text,p_mode text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  item jsonb;
  job train_e_private.coding_jobs%rowtype;
  first_submit boolean;
  cost int := 0;
begin
  if p_mode is null or p_mode not in ('samples','submit') or p_code is null
    or length(btrim(p_code)) = 0 or length(p_code) > 12000 then
      raise exception 'Invalid coding entry' using errcode = '22023';
  end if;
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id,activity into pinned,item from train_e_private.open_activity(p_course,p_level,p_activity);
  if pinned is null or item->>'kind' <> 'coding' then raise exception 'Coding problem unavailable' using errcode = '42501'; end if;
  select * into job from train_e_private.coding_jobs where student_id = auth.uid() and version_id = pinned
    and activity_id = p_activity and mode = p_mode and verdict = 'pending' and evaluation_id is null
    and cycle = train_e_private.activity_cycle(auth.uid(),pinned,p_activity) order by requested_at desc limit 1;
  if found then return train_e_private.coding_job_view(job); end if;
  first_submit := p_mode = 'submit' and not exists (select from train_e_private.coding_jobs
    where student_id = auth.uid() and version_id = pinned and activity_id = p_activity and first_submission);
  if first_submit and exists (select from train_e_private.assessment_hints
    where student_id = auth.uid() and version_id = pinned and activity_id = p_activity and question_id = p_activity)
  then cost := (item->'coding'->>'hintXpCost')::int; end if;
  insert into train_e_private.coding_jobs (student_id,version_id,level_id,activity_id,mode,code,first_submission,hint_cost,xp)
    values (auth.uid(),pinned,p_level,p_activity,p_mode,p_code,first_submit,cost,(item->'coding'->>'xp')::int)
    returning * into job;
  return train_e_private.coding_job_view(job);
end;
$$;

create or replace function public.student_workbench_enqueue(
  p_course uuid,p_level uuid,p_activity uuid,p_code text,p_mode text,p_language_id integer
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  job train_e_private.coding_jobs%rowtype;
  recorded jsonb;
begin
  if p_language_id is null or p_language_id not in (54,62,63,71) then
    raise exception 'Language unavailable' using errcode = '22023';
  end if;
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id into pinned from train_e_private.open_activity(p_course,p_level,p_activity);
  select * into job from train_e_private.coding_jobs where student_id = auth.uid() and version_id = pinned
    and activity_id = p_activity and mode = p_mode and verdict = 'pending' and evaluation_id is null
    and cycle = train_e_private.activity_cycle(auth.uid(),pinned,p_activity) order by requested_at desc limit 1;
  if found then
    if job.language_id <> p_language_id or job.code <> p_code then
      raise exception 'A coding job is already pending' using errcode = '40001';
    end if;
    return train_e_private.coding_job_view(job);
  end if;
  recorded := public.student_enqueue_code(p_course,p_level,p_activity,p_code,p_mode);
  update train_e_private.coding_jobs set language_id = p_language_id
  where id = (recorded->>'id')::uuid and student_id = auth.uid() returning * into job;
  return train_e_private.coding_job_view(job);
end;
$$;

commit;
