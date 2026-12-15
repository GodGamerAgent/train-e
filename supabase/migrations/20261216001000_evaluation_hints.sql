begin;

alter table train_e_private.evaluation_attempts add column hints jsonb not null default '{}'::jsonb;

create function public.reveal_evaluation_hint(p_attempt uuid,p_item uuid,p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  work train_e_private.evaluation_attempts%rowtype;
  course uuid;
  item jsonb;
  hint text;
  cost integer;
begin
  select v.course_id into course from train_e_private.evaluation_attempts e
    join public.course_versions v on v.id = e.version_id where e.id = p_attempt and e.student_id = auth.uid();
  perform from public.enrollments where student_id = auth.uid() and course_id = course for update;
  select * into work from train_e_private.evaluation_attempts where id = p_attempt and student_id = auth.uid() for update;
  select activity into item from train_e_private.open_activity(course,work.level_id,work.activity_id) where version_id = work.version_id;
  if not found or work.state <> 'working' or work.deadline <= clock_timestamp()
    or work.cycle <> train_e_private.activity_cycle(work.student_id,work.version_id,work.activity_id)
    then raise exception 'Hint unavailable' using errcode = '42501'; end if;
  if p_kind = 'quiz' then
    select nullif(btrim(q->>'hint'),''),train_e_private.hint_cost(q) into hint,cost
    from jsonb_array_elements(item->'assessment'->'questions') q where q->>'id' = p_item::text;
  elsif p_kind = 'coding' then
    select nullif(btrim(t->'coding'->>'hint'),''),least((t->>'points')::integer,(t->'coding'->>'hintXpCost')::integer) into hint,cost
    from jsonb_array_elements(item->'evaluation'->'coding') t where t->>'id' = p_item::text;
  end if;
  if hint is null then raise exception 'Hint unavailable' using errcode = '42501'; end if;
  update train_e_private.evaluation_attempts set hints = hints || jsonb_build_object(p_kind || ':' || p_item::text,cost)
    where id = p_attempt;
  return hint;
end;
$$;
revoke all on function public.reveal_evaluation_hint(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.reveal_evaluation_hint(uuid,uuid,text) to authenticated;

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
  available_xp integer;
  hint_cost integer;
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
  available_xp := (item->'evaluation'->>'xp')::integer;
  select least(available_xp,coalesce((
    select sum(least((result->>'earnedPoints')::integer,(work.hints->>('quiz:' || (result->>'questionId')))::integer))
    from jsonb_array_elements(work.quiz_grade->'results') result
    where result->>'status' = 'correct' and work.hints ? ('quiz:' || (result->>'questionId'))
  ),0) + coalesce((
    select sum((work.hints->>('coding:' || j.activity_id::text))::integer)
    from train_e_private.coding_jobs j where j.evaluation_id = p_id and j.mode = 'submit' and j.verdict = 'accepted'
  ),0)) into hint_cost;
  passed := not unavailable and available > 0 and earned * 100 >= available * (item->'evaluation'->>'passPercent')::integer;
  if passed and work.cycle = train_e_private.activity_cycle(work.student_id,work.version_id,work.activity_id) and not exists (
    select from train_e_private.evaluation_attempts a where a.id <> work.id and a.student_id = work.student_id
      and a.version_id = work.version_id and a.activity_id = work.activity_id and a.submitted_at < work.submitted_at
      and a.state in ('passed','failed')
  ) and train_e_private.record_xp_award(work.student_id,snapshot.course_id,work.version_id,work.level_id,
    work.activity_id,'activity',item->>'kind',work.id,snapshot.title,item->>'title',available_xp - hint_cost,hint_cost)
    then awarded := available_xp - hint_cost; end if;
  update train_e_private.evaluation_attempts set state = case when unavailable then 'unavailable' when passed then 'passed' else 'failed' end,
    score = case when not unavailable then earned end,possible = available,xp = awarded where id = p_id;
end;
$$;

commit;
