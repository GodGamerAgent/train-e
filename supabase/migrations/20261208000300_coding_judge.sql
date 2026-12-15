begin;

alter function train_e_private.validate_outline(jsonb,boolean) rename to validate_course_structure;

create function train_e_private.validate_outline(outline jsonb,publishing boolean) returns void
language plpgsql set search_path = ''
as $$
declare
  normalized jsonb;
  item jsonb;
  problem jsonb;
  cases jsonb;
begin
  if jsonb_typeof(outline) is distinct from 'array' or octet_length(outline::text) > 1000000 then
    raise exception 'Invalid outline' using errcode = '22023';
  end if;
  normalized := outline;
  for item in
    select jsonb_build_object('path',array[(mi-1)::text,'levels',(li-1)::text,'activities',(ai-1)::text], 'activity', a)
    from jsonb_array_elements(outline) with ordinality milestones(m,mi)
    cross join lateral jsonb_array_elements(m->'levels') with ordinality levels(l,li)
    cross join lateral jsonb_array_elements(l->'activities') with ordinality activities(a,ai)
    where a->>'kind' = 'coding'
  loop
    problem := item->'activity'->'coding';
    if jsonb_typeof(problem) is distinct from 'object'
      or jsonb_typeof(problem->'statement') is distinct from 'string' or length(problem->>'statement') > 4000
      or jsonb_typeof(problem->'constraints') is distinct from 'string' or length(problem->>'constraints') > 4000
      or jsonb_typeof(problem->'starter') is distinct from 'string' or length(problem->>'starter') > 12000
      or not coalesce(problem->>'xp' ~ '^[0-9]{1,4}$',false) or (problem->>'xp')::int > 1000
      or not coalesce(problem->>'hintXpCost' ~ '^[0-9]{1,4}$',false)
      or (problem->>'hintXpCost')::int > (problem->>'xp')::int
      or length(problem->>'hint') > 4000
      or (publishing and nullif(btrim(problem->>'statement'),'') is null)
    then raise exception 'Invalid coding problem' using errcode = '22023'; end if;
    foreach cases in array array[problem->'samples', problem->'hidden'] loop
      if jsonb_typeof(cases) is distinct from 'array' then
        raise exception 'Invalid coding cases' using errcode = '22023';
      end if;
      if jsonb_array_length(cases) > 8 or (publishing and jsonb_array_length(cases) = 0) or exists (
        select from jsonb_array_elements(cases) c where jsonb_typeof(c->'input') is distinct from 'string'
          or jsonb_typeof(c->'output') is distinct from 'string' or length(c->>'input') > 2000 or length(c->>'output') > 2000
      ) then raise exception 'Invalid coding cases' using errcode = '22023'; end if;
    end loop;
    normalized := jsonb_set(normalized,
      array(select jsonb_array_elements_text(item->'path')),
      ((item->'activity') - 'coding' - 'assessment') || jsonb_build_object('kind','practice'));
  end loop;
  perform train_e_private.validate_course_structure(normalized,publishing);
end;
$$;
revoke all on function train_e_private.validate_outline(jsonb,boolean) from public,anon,authenticated;

create or replace function train_e_private.student_safe_activities(activities jsonb, include_content boolean)
returns jsonb language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('id',a->'id','title',a->'title','kind',a->'kind','required',a->'required')
    || case when include_content then
      case a->>'kind'
        when 'lesson' then jsonb_strip_nulls(jsonb_build_object('blocks',a->'blocks'))
        when 'coding' then jsonb_build_object('coding',jsonb_build_object(
          'statement',a->'coding'->'statement','constraints',a->'coding'->'constraints',
          'starter',a->'coding'->'starter','xp',a->'coding'->'xp','hintXpCost',a->'coding'->'hintXpCost',
          'samples',a->'coding'->'samples','hasHint',nullif(btrim(a->'coding'->>'hint'),'') is not null))
        else jsonb_strip_nulls(jsonb_build_object('assessment',train_e_private.student_safe_assessment(a->'assessment')))
      end
    else '{}'::jsonb end order by pos
  ),'[]'::jsonb) from jsonb_array_elements(activities) with ordinality items(a,pos);
$$;

create table train_e_private.coding_jobs (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.members(id) on delete cascade,
  version_id uuid not null references public.course_versions(id) on delete cascade,
  level_id uuid not null,
  activity_id uuid not null,
  mode text not null check (mode in ('samples','submit')),
  code text not null,
  verdict text not null default 'pending' check (verdict in (
    'pending','accepted','wrong_answer','runtime_error','time_limit','judge_unavailable'
  )),
  requested_at timestamptz not null default clock_timestamp(),
  first_submission boolean not null,
  hint_cost integer not null,
  xp integer not null,
  sample_results jsonb,
  lease uuid,
  lease_until timestamptz,
  tries integer not null default 0
);
create index coding_jobs_student_idx on train_e_private.coding_jobs
  (student_id,version_id,activity_id,requested_at desc);
create index coding_jobs_pending_idx on train_e_private.coding_jobs (requested_at) where verdict = 'pending';
create unique index coding_jobs_first_idx on train_e_private.coding_jobs (student_id,version_id,activity_id)
  where first_submission;

create function train_e_private.coding_job_view(j train_e_private.coding_jobs) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',j.id,'mode',j.mode,'code',j.code,'verdict',j.verdict,
    'firstSubmission',j.first_submission,'hintXpDeduction',j.hint_cost,
    'xpEarned',case when j.first_submission and j.verdict = 'accepted' then j.xp - j.hint_cost else 0 end,
    'sampleResults',case when j.mode = 'samples' then j.sample_results end
  ));
$$;

create function public.student_coding_runs(p_course uuid,p_level uuid,p_activity uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(train_e_private.coding_job_view(q.job) order by q.requested_at desc),'[]'::jsonb)
  from (
    select j as job,j.requested_at from train_e_private.open_activity(p_course,p_level,p_activity) scope
    join train_e_private.coding_jobs j on j.student_id = auth.uid() and j.version_id = scope.version_id
      and j.level_id = p_level and j.activity_id = p_activity
    order by j.first_submission desc,j.requested_at desc limit 20
  ) q;
$$;

create function public.student_enqueue_code(p_course uuid,p_level uuid,p_activity uuid,p_code text,p_mode text)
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
    and activity_id = p_activity and mode = p_mode and verdict = 'pending' order by requested_at desc limit 1;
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

create function public.claim_coding_job() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  job train_e_private.coding_jobs%rowtype;
  cases jsonb;
begin
  update train_e_private.coding_jobs set verdict = 'judge_unavailable'
    where verdict = 'pending' and tries >= 3 and lease_until < now();
  select * into job from train_e_private.coding_jobs
  where verdict = 'pending' and (lease_until is null or lease_until < now())
  order by requested_at for update skip locked limit 1;
  if not found then return null; end if;
  update train_e_private.coding_jobs set lease = gen_random_uuid(), lease_until = now() + interval '30 seconds', tries = tries + 1
    where id = job.id returning * into job;
  select case when job.mode = 'samples' then a->'coding'->'samples'
    else (a->'coding'->'samples') || (a->'coding'->'hidden') end into cases
  from public.course_versions v
  cross join lateral jsonb_array_elements(v.outline->0->'levels'->0->'activities') a
  where v.id = job.version_id and a->>'id' = job.activity_id::text;
  return jsonb_build_object('id',job.id,'lease',job.lease,'code',job.code,'mode',job.mode,'cases',cases);
end;
$$;

create function public.finish_coding_job(p_id uuid,p_lease uuid,p_verdict text,p_sample_results jsonb)
returns void language sql security definer set search_path = ''
as $$
  update train_e_private.coding_jobs set verdict = p_verdict,
    sample_results = case when mode = 'samples' then p_sample_results end, lease_until = null
  where id = p_id and lease = p_lease and verdict = 'pending' and p_verdict <> 'pending';
$$;

revoke all on function public.student_coding_runs(uuid,uuid,uuid), public.student_enqueue_code(uuid,uuid,uuid,text,text),
  public.claim_coding_job(),public.finish_coding_job(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.student_coding_runs(uuid,uuid,uuid),public.student_enqueue_code(uuid,uuid,uuid,text,text) to authenticated;
grant execute on function public.claim_coding_job(),public.finish_coding_job(uuid,uuid,text,jsonb) to service_role;
commit;
