begin;

create table public.workbench_problems (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  definition jsonb not null check (jsonb_typeof(definition) = 'object')
);
alter table public.workbench_problems enable row level security;
revoke all on public.workbench_problems from public, anon, authenticated, service_role;
grant select,insert,update,delete on public.workbench_problems to service_role;

alter table train_e_private.coding_jobs add column language_id integer not null default 63
  check (language_id in (54,62,63,71));
alter table train_e_private.coding_jobs add column test_result jsonb;
alter table train_e_private.coding_jobs drop constraint coding_jobs_verdict_check;
alter table train_e_private.coding_jobs add check (verdict in (
  'pending','accepted','wrong_answer','runtime_error','time_limit','compilation_error','judge_unavailable'
));

create or replace function train_e_private.coding_job_view(j train_e_private.coding_jobs) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',j.id,'mode',j.mode,'code',j.code,'verdict',j.verdict, 'languageId',j.language_id,
    'firstSubmission',j.first_submission,'hintXpDeduction',j.hint_cost,
    'xpEarned',case when j.first_submission and j.verdict = 'accepted' then j.xp - j.hint_cost else 0 end,
    'sampleResults',case when j.mode = 'samples' then j.sample_results end,
    'testResult',j.test_result
  ));
$$;

create function public.student_workbench_enqueue(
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
    and activity_id = p_activity and mode = p_mode and verdict = 'pending' order by requested_at desc limit 1;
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

create or replace function public.claim_coding_job() returns jsonb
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
  select (select jsonb_agg(jsonb_build_object('input',i->'input','expectedOutput',i->'output','isHidden',hidden)
    order by hidden,pos)
    from (
      select i,pos,false as hidden from jsonb_array_elements(a->'coding'->'samples') with ordinality samples(i,pos)
      union all
      select i,pos,true as hidden from jsonb_array_elements(a->'coding'->'hidden') with ordinality tests(i,pos)
        where job.mode = 'submit'
    ) inputs) into cases
  from public.course_versions v
  cross join lateral jsonb_array_elements(v.outline->0->'levels'->0->'activities') a
  where v.id = job.version_id and a->>'id' = job.activity_id::text;
  return jsonb_build_object('id',job.id,'lease',job.lease,'code',job.code,'mode',job.mode,'cases',cases,'languageId',job.language_id);
end;
$$;

create function public.finish_workbench_job(p_id uuid,p_lease uuid,p_verdict text,p_result jsonb,p_sample_results jsonb)
returns void language sql security definer set search_path = ''
as $$
  update train_e_private.coding_jobs set verdict = p_verdict,
    sample_results = case when mode = 'samples' then p_sample_results end,
    test_result = p_result, lease_until = null
  where id = p_id and lease = p_lease and verdict = 'pending' and p_verdict <> 'pending';
$$;

revoke all on function public.student_workbench_enqueue(uuid,uuid,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.student_workbench_enqueue(uuid,uuid,uuid,text,text,integer) to authenticated;
revoke all on function public.finish_workbench_job(uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.finish_workbench_job(uuid,uuid,text,jsonb,jsonb) to service_role;

commit;
