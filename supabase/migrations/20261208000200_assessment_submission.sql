begin;

create function train_e_private.open_activity(p_course uuid, p_level uuid, p_activity uuid)
returns table (version_id uuid, activity jsonb)
language sql stable security definer set search_path = ''
as $$
  select e.course_version_id, a.item from public.enrollments e
  join public.course_versions v on (v.course_id, v.id) = (e.course_id, e.course_version_id)
  cross join lateral jsonb_array_elements(v.outline->0->'levels'->0->'activities') a(item)
  where e.student_id = auth.uid() and e.course_id = p_course and train_e_private.has_role('student')
    and v.outline->0->'levels'->0->>'id' = p_level::text and a.item->>'id' = p_activity::text;
$$;
revoke all on function train_e_private.open_activity(uuid, uuid, uuid) from public, anon, authenticated;

create function train_e_private.hint_cost(p_question jsonb) returns integer
language sql immutable set search_path = ''
as $$
  select least(coalesce((p_question->>'points')::integer, 1),
    case when p_question->>'hintXpCost' ~ '^[0-9]{1,4}$' then (p_question->>'hintXpCost')::integer else 1 end);
$$;
revoke all on function train_e_private.hint_cost(jsonb) from public, anon, authenticated;

create table train_e_private.assessment_hints (
  student_id uuid not null references public.members(id) on delete cascade,
  version_id uuid not null references public.course_versions(id) on delete cascade,
  activity_id uuid not null,
  question_id uuid not null,
  primary key (student_id, version_id, activity_id, question_id)
);

create function public.student_assessment_hint(p_course uuid, p_level uuid, p_activity uuid, p_question uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  item jsonb;
  hint text;
begin
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id, activity into pinned, item from train_e_private.open_activity(p_course,p_level,p_activity);
  select nullif(btrim(q->>'hint'), '') into hint
  from jsonb_array_elements(item->'assessment'->'questions') q where q->>'id' = p_question::text;
  if item->>'kind' = 'coding' and p_question = p_activity then hint := nullif(btrim(item->'coding'->>'hint'), ''); end if;
  if hint is null then raise exception 'Hint unavailable' using errcode = '42501'; end if;
  if not exists (select from public.quiz_attempts where student_id = auth.uid() and course_version_id = pinned and activity_id = p_activity) then
    insert into train_e_private.assessment_hints values (auth.uid(), pinned, p_activity, p_question)
    on conflict do nothing;
  end if;
  return hint;
end;
$$;

create or replace function train_e_private.student_safe_assessment(assessment jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(assessment) = 'object' then jsonb_strip_nulls(jsonb_build_object(
    'instructions', assessment->'instructions',
    'questions', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', q->'id', 'type', q->'type', 'prompt', q->'prompt', 'points', q->'points',
      'options', case when jsonb_typeof(q->'options') = 'array' then (
        select jsonb_agg(jsonb_build_object('id', o->'id', 'text', o->'text') order by op)
        from jsonb_array_elements(q->'options') with ordinality options(o, op)
      ) end,
      'hasHint', case when nullif(btrim(q->>'hint'), '') is not null then true end,
      'hintXpCost', case when nullif(btrim(q->>'hint'), '') is not null then train_e_private.hint_cost(q) end
    )) order by pos) from jsonb_array_elements(assessment->'questions') with ordinality questions(q,pos)), '[]'::jsonb)
  )) end;
$$;

revoke execute on function public.student_grade_activity(uuid,uuid,uuid,jsonb,uuid) from authenticated;
alter function public.student_grade_activity(uuid,uuid,uuid,jsonb,uuid) rename to save_assessment_grade;
alter function public.save_assessment_grade(uuid,uuid,uuid,jsonb,uuid) set schema train_e_private;

create function public.student_grade_activity(p_course uuid,p_level uuid,p_activity uuid,p_answers jsonb,
  p_attempt_id uuid default gen_random_uuid()) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  item jsonb;
  base jsonb;
  first_submission boolean;
  review jsonb;
  xp integer;
begin
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id, activity into pinned,item from train_e_private.open_activity(p_course,p_level,p_activity);
  if pinned is null or item->'assessment' is null then
    raise exception 'Assessment unavailable' using errcode = '42501';
  end if;
  base := train_e_private.save_assessment_grade(p_course,p_level,p_activity,p_answers,p_attempt_id);
  if base ? 'xpEligible' then return base; end if;
  if jsonb_array_length(base->'results') = 0 or exists (
    select from jsonb_array_elements(base->'results') r where r->>'status' = 'unanswered'
  ) then raise exception 'Answer every question before submitting' using errcode = '22023'; end if;

  select not exists (select from public.quiz_attempts where student_id = auth.uid()
    and course_version_id = pinned and activity_id = p_activity and id <> p_attempt_id) into first_submission;
  select jsonb_agg(details order by pos), coalesce(sum((details->>'xpEarned')::integer),0)
  into review, xp
  from (
    select r || jsonb_strip_nulls(jsonb_build_object(
      'hintXpDeduction',case when first_submission and h.question_id is not null
        then least(train_e_private.hint_cost(q), (r->>'earnedPoints')::integer) else 0 end,
      'xpEarned',case when first_submission then greatest(0,(r->>'earnedPoints')::integer -
        case when h.question_id is not null then train_e_private.hint_cost(q) else 0 end) else 0 end,
      'optionFeedback',case when jsonb_typeof(q->'options') = 'array' then (
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'optionId',o->'id','correct',coalesce((q->'correctOptionIds') ? (o->>'id'),false),
          'explanation',nullif(btrim(o->>'explanation'),'')
        )) order by op) from jsonb_array_elements(q->'options') with ordinality options(o,op)
      ) end
    )) details, pos
    from jsonb_array_elements(base->'results') with ordinality results(r,pos)
    join lateral jsonb_array_elements(item->'assessment'->'questions') q on q->>'id' = r->>'questionId'
    left join train_e_private.assessment_hints h on h.student_id = auth.uid() and h.version_id = pinned
      and h.activity_id = p_activity and h.question_id::text = r->>'questionId'
  ) feedback;

  base := base || jsonb_build_object('results',review,'xpEligible',first_submission,'xpEarned',xp);
  update public.quiz_attempts set grade = base - 'attemptId' - 'submittedAt' where student_id = auth.uid() and id = p_attempt_id;
  return base;
end;
$$;

create function public.student_initial_assessment(p_course uuid,p_level uuid,p_activity uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id',a.id,'answers',a.answers,'grade',a.grade)
  from train_e_private.open_activity(p_course,p_level,p_activity) scope
  join public.quiz_attempts a on a.student_id = auth.uid() and a.course_version_id = scope.version_id
    and a.activity_id = p_activity and a.level_id = p_level
  order by a.submitted_at,a.id limit 1;
$$;

revoke all on function public.student_assessment_hint(uuid,uuid,uuid,uuid),
  public.student_grade_activity(uuid,uuid,uuid,jsonb,uuid),public.student_initial_assessment(uuid,uuid,uuid)
from public,anon,authenticated;
grant execute on function public.student_assessment_hint(uuid,uuid,uuid,uuid),
  public.student_grade_activity(uuid,uuid,uuid,jsonb,uuid),public.student_initial_assessment(uuid,uuid,uuid)
to authenticated;
commit;
