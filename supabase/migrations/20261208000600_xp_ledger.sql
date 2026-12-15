begin;

-- Step 07: Server-side XP ledger for published activities.
-- Enforces one award per student and published reward item across retries,
-- concurrent grading requests, duplicate judge completions, and future milestone repeats.
create table public.xp_awards (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.members(id) on delete cascade,
  course_id uuid not null,
  course_version_id uuid not null,
  level_id uuid not null,
  activity_id uuid not null,
  reward_key text not null check (length(btrim(reward_key)) > 0 and length(reward_key) <= 120),
  source_kind text not null check (source_kind in ('assessment', 'coding')),
  source_id uuid not null,
  course_title text not null,
  activity_title text not null,
  xp integer not null check (xp > 0),
  hint_xp_deduction integer not null default 0 check (hint_xp_deduction >= 0),
  awarded_at timestamptz not null default clock_timestamp(),
  foreign key (course_id, course_version_id)
    references public.course_versions(course_id, id) on delete cascade,
  constraint xp_awards_student_reward_unique
    unique (student_id, course_version_id, activity_id, reward_key)
);

create index xp_awards_student_history_idx
  on public.xp_awards (student_id, awarded_at desc, id desc);
create index xp_awards_version_idx
  on public.xp_awards (course_id, course_version_id);

alter table public.xp_awards enable row level security;
revoke all on public.xp_awards from public, anon, authenticated, service_role;
grant select on public.xp_awards to authenticated, service_role;

create policy xp_awards_student_select on public.xp_awards
  for select to authenticated
  using (student_id = auth.uid() and train_e_private.has_role('student'));

create function train_e_private.record_xp_award(
  p_student_id uuid,
  p_course_id uuid,
  p_course_version_id uuid,
  p_level_id uuid,
  p_activity_id uuid,
  p_reward_key text,
  p_source_kind text,
  p_source_id uuid,
  p_course_title text,
  p_activity_title text,
  p_xp integer,
  p_hint_xp_deduction integer default 0,
  p_awarded_at timestamptz default clock_timestamp()
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  inserted_id uuid;
begin
  if p_xp is null or p_xp <= 0 then
    return false;
  end if;

  insert into public.xp_awards (
    student_id, course_id, course_version_id, level_id, activity_id,
    reward_key, source_kind, source_id, course_title, activity_title,
    xp, hint_xp_deduction, awarded_at
  ) values (
    p_student_id, p_course_id, p_course_version_id, p_level_id, p_activity_id,
    p_reward_key, p_source_kind, p_source_id,
    coalesce(nullif(btrim(p_course_title), ''), 'Untitled course'),
    coalesce(nullif(btrim(p_activity_title), ''), 'Untitled activity'),
    p_xp, greatest(0, coalesce(p_hint_xp_deduction, 0)),
    coalesce(p_awarded_at, clock_timestamp())
  )
  on conflict on constraint xp_awards_student_reward_unique do nothing
  returning id into inserted_id;

  return inserted_id is not null;
end;
$$;
revoke all on function train_e_private.record_xp_award(
  uuid, uuid, uuid, uuid, uuid, text, text, uuid, text, text, integer, integer, timestamptz
) from public, anon, authenticated;

create function train_e_private.version_activity_title(
  p_outline jsonb,
  p_activity_id uuid
) returns text
language sql immutable set search_path = ''
as $$
  select a.item->>'title'
  from jsonb_array_elements(p_outline) m(item)
  cross join lateral jsonb_array_elements(m.item->'levels') l(item)
  cross join lateral jsonb_array_elements(l.item->'activities') a(item)
  where a.item->>'id' = p_activity_id::text
  limit 1;
$$;
revoke all on function train_e_private.version_activity_title(jsonb, uuid) from public, anon, authenticated;

-- Guard coding hints against being recorded after the first coding submission as well.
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

-- Record XP in public.xp_awards when finalizing an eligible first assessment submission.
create or replace function public.student_grade_activity(
  p_course uuid, p_level uuid, p_activity uuid, p_answers jsonb,
  p_attempt_id uuid default gen_random_uuid()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  item jsonb;
  base jsonb;
  first_submission boolean;
  review jsonb;
  xp integer;
  hint_deduction integer;
  course_title text;
begin
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id, activity into pinned, item from train_e_private.open_activity(p_course, p_level, p_activity);
  if pinned is null or item->'assessment' is null then
    raise exception 'Assessment unavailable' using errcode = '42501';
  end if;
  base := train_e_private.save_assessment_grade(p_course, p_level, p_activity, p_answers, p_attempt_id);
  if base ? 'xpEligible' then
    return base;
  end if;
  if jsonb_array_length(base->'results') = 0 or exists (
    select from jsonb_array_elements(base->'results') r where r->>'status' = 'unanswered'
  ) then
    raise exception 'Answer every question before submitting' using errcode = '22023';
  end if;

  select not exists (
    select from public.quiz_attempts
    where student_id = auth.uid()
      and course_version_id = pinned
      and activity_id = p_activity
      and id <> p_attempt_id
  ) into first_submission;

  select
    jsonb_agg(details order by pos),
    coalesce(sum((details->>'xpEarned')::integer), 0),
    coalesce(sum((details->>'hintXpDeduction')::integer), 0)
  into review, xp, hint_deduction
  from (
    select r || jsonb_strip_nulls(jsonb_build_object(
      'hintXpDeduction', case when first_submission and h.question_id is not null
        then least(train_e_private.hint_cost(q), (r->>'earnedPoints')::integer) else 0 end,
      'xpEarned', case when first_submission then greatest(0, (r->>'earnedPoints')::integer -
        case when h.question_id is not null then train_e_private.hint_cost(q) else 0 end) else 0 end,
      'optionFeedback', case when jsonb_typeof(q->'options') = 'array' then (
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'optionId', o->'id', 'correct', coalesce((q->'correctOptionIds') ? (o->>'id'), false),
          'explanation', nullif(btrim(o->>'explanation'), '')
        )) order by op) from jsonb_array_elements(q->'options') with ordinality options(o, op)
      ) end
    )) details, pos
    from jsonb_array_elements(base->'results') with ordinality results(r, pos)
    join lateral jsonb_array_elements(item->'assessment'->'questions') q on q->>'id' = r->>'questionId'
    left join train_e_private.assessment_hints h on h.student_id = auth.uid() and h.version_id = pinned
      and h.activity_id = p_activity and h.question_id::text = r->>'questionId'
  ) feedback;

  base := base || jsonb_build_object('results', review, 'xpEligible', first_submission, 'xpEarned', xp);
  update public.quiz_attempts
  set grade = base - 'attemptId' - 'submittedAt'
  where student_id = auth.uid() and id = p_attempt_id;

  if first_submission and xp > 0 then
    select v.title into course_title
    from public.course_versions v
    where v.id = pinned;

    perform train_e_private.record_xp_award(
      auth.uid(),
      p_course,
      pinned,
      p_level,
      p_activity,
      'activity',
      'assessment',
      p_attempt_id,
      course_title,
      item->>'title',
      xp,
      hint_deduction,
      (base->>'submittedAt')::timestamptz
    );
  end if;

  return base;
end;
$$;

create function train_e_private.record_coding_job_xp(p_job train_e_private.coding_jobs)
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
  if p_job.mode <> 'submit' or not p_job.first_submission or p_job.verdict <> 'accepted' then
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
revoke all on function train_e_private.record_coding_job_xp(train_e_private.coding_jobs)
  from public, anon, authenticated;

-- Record XP atomically when finalizing an eligible first coding submission.
create or replace function public.finish_coding_job(
  p_id uuid, p_lease uuid, p_verdict text, p_sample_results jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  job train_e_private.coding_jobs%rowtype;
begin
  update train_e_private.coding_jobs
  set verdict = p_verdict,
      sample_results = case when mode = 'samples' then p_sample_results end,
      lease_until = null
  where id = p_id and lease = p_lease and verdict = 'pending' and p_verdict <> 'pending'
  returning * into job;

  if found then
    perform train_e_private.record_coding_job_xp(job);
  end if;
end;
$$;

create or replace function public.finish_workbench_job(
  p_id uuid, p_lease uuid, p_verdict text, p_result jsonb, p_sample_results jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  job train_e_private.coding_jobs%rowtype;
begin
  update train_e_private.coding_jobs
  set verdict = p_verdict,
      sample_results = case when mode = 'samples' then p_sample_results end,
      test_result = p_result,
      lease_until = null
  where id = p_id and lease = p_lease and verdict = 'pending' and p_verdict <> 'pending'
  returning * into job;

  if found then
    perform train_e_private.record_coding_job_xp(job);
  end if;
end;
$$;

-- Idempotent backfill of existing eligible first submissions saved before Step 07.
insert into public.xp_awards (
  student_id, course_id, course_version_id, level_id, activity_id,
  reward_key, source_kind, source_id, course_title, activity_title,
  xp, hint_xp_deduction, awarded_at
)
select distinct on (a.student_id, a.course_version_id, a.activity_id)
  a.student_id,
  a.course_id,
  a.course_version_id,
  a.level_id,
  a.activity_id,
  'activity',
  'assessment',
  a.id,
  coalesce(nullif(btrim(v.title), ''), 'Untitled course'),
  coalesce(nullif(btrim(train_e_private.version_activity_title(v.outline, a.activity_id)), ''), 'Untitled activity'),
  (a.grade->>'xpEarned')::integer,
  coalesce((
    select sum(coalesce((r->>'hintXpDeduction')::integer, 0))
    from jsonb_array_elements(coalesce(a.grade->'results', '[]'::jsonb)) r
  ), 0),
  a.submitted_at
from public.quiz_attempts a
join public.course_versions v on (v.course_id, v.id) = (a.course_id, a.course_version_id)
where coalesce((a.grade->>'xpEligible')::boolean, false)
  and coalesce((a.grade->>'xpEarned')::integer, 0) > 0
order by a.student_id, a.course_version_id, a.activity_id, a.submitted_at asc, a.id asc
on conflict on constraint xp_awards_student_reward_unique do nothing;

insert into public.xp_awards (
  student_id, course_id, course_version_id, level_id, activity_id,
  reward_key, source_kind, source_id, course_title, activity_title,
  xp, hint_xp_deduction, awarded_at
)
select
  j.student_id,
  v.course_id,
  j.version_id,
  j.level_id,
  j.activity_id,
  'activity',
  'coding',
  j.id,
  coalesce(nullif(btrim(v.title), ''), 'Untitled course'),
  coalesce(nullif(btrim(train_e_private.version_activity_title(v.outline, j.activity_id)), ''), 'Untitled activity'),
  greatest(0, j.xp - least(greatest(0, j.xp), greatest(0, j.hint_cost))),
  least(greatest(0, j.xp), greatest(0, j.hint_cost)),
  j.requested_at
from train_e_private.coding_jobs j
join public.course_versions v on v.id = j.version_id
where j.mode = 'submit'
  and j.first_submission
  and j.verdict = 'accepted'
  and greatest(0, j.xp - least(greatest(0, j.xp), greatest(0, j.hint_cost))) > 0
on conflict on constraint xp_awards_student_reward_unique do nothing;

commit;
