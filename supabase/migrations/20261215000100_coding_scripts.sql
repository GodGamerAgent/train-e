begin;

alter function train_e_private.validate_outline(jsonb, boolean) rename to validate_outline_before_scripts;

create function train_e_private.validate_outline(outline jsonb, publishing boolean)
returns void language plpgsql set search_path = ''
as $$
begin
  perform train_e_private.validate_outline_before_scripts(outline, publishing);
  if exists (
    select from jsonb_array_elements(outline) m
    cross join lateral jsonb_array_elements(m->'levels') l
    cross join lateral jsonb_array_elements(l->'activities') a
    where a->>'kind' = 'coding' and (a->'coding') ? 'driverCode'
      and (jsonb_typeof(a->'coding'->'driverCode') is distinct from 'string'
        or length(a->'coding'->>'driverCode') > 12000)
  ) then raise exception 'Invalid coding script' using errcode = '22023'; end if;
end;
$$;
revoke all on function train_e_private.validate_outline(jsonb, boolean) from public, anon, authenticated;

create function public.workbench_course_driver(p_course uuid, p_version integer, p_level uuid, p_activity uuid)
returns text language sql stable set search_path = ''
as $$
  select nullif(a->'coding'->>'driverCode', '')
  from public.course_versions v
  cross join lateral jsonb_array_elements(v.outline) m
  cross join lateral jsonb_array_elements(m->'levels') l
  cross join lateral jsonb_array_elements(l->'activities') a
  where v.course_id = p_course and v.number = p_version
    and l->>'id' = p_level::text and a->>'id' = p_activity::text and a->>'kind' = 'coding';
$$;
revoke all on function public.workbench_course_driver(uuid, integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.workbench_course_driver(uuid, integer, uuid, uuid) to service_role;

create or replace function public.claim_coding_job() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  job train_e_private.coding_jobs%rowtype;
  cases jsonb;
  driver text;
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
    ) inputs),
    case when job.language_id = 63 then nullif(a->'coding'->>'driverCode', '') end
    into cases, driver
  from public.course_versions v
  cross join lateral jsonb_array_elements(v.outline) m
  cross join lateral jsonb_array_elements(m->'levels') l
  cross join lateral jsonb_array_elements(l->'activities') a
  where v.id = job.version_id and l->>'id' = job.level_id::text and a->>'id' = job.activity_id::text;
  return jsonb_build_object('id',job.id,'lease',job.lease,'code',job.code,'mode',job.mode,'cases',cases,'languageId',job.language_id,'driverCode',driver);
end;
$$;

commit;
