begin;

create table train_e_private.course_interviewers (
  course_id uuid primary key references public.courses(id) on delete cascade,
  interviewer uuid not null references public.members(id) on delete cascade
);

create table train_e_private.milestone_interviews (
  id uuid not null unique default gen_random_uuid(),
  student_id uuid not null references public.members(id) on delete cascade,
  version_id uuid not null references public.course_versions(id) on delete cascade,
  milestone_id uuid not null,
  cycle integer not null check (cycle > 0),
  state text not null check (state in ('working','pending','passed','failed')),
  requested_at timestamptz,
  scheduled_at timestamptz,
  meeting text,
  feedback text,
  decided_at timestamptz,
  decided_by uuid references public.members(id) on delete set null,
  primary key (student_id,version_id,milestone_id,cycle)
);

create function train_e_private.milestone_cycle(student uuid,version uuid,milestone uuid)
returns integer language sql stable set search_path = '' as $$
  select coalesce(max(i.cycle),1) from train_e_private.milestone_interviews i
  where (i.student_id,i.version_id,i.milestone_id) = (student,version,milestone);
$$;

create or replace function train_e_private.activity_cycle(student uuid,version uuid,activity uuid)
returns integer language sql stable set search_path = '' as $$
  select coalesce((select train_e_private.milestone_cycle(student,version,l.milestone_id)
    from public.course_versions v cross join lateral train_e_private.course_levels(v.outline) l
    where v.id = version and exists (select from jsonb_array_elements(l.level_data->'activities') a where a->>'id' = activity::text)
    limit 1),1);
$$;

alter table train_e_private.lesson_progress add column cycle integer not null default 1;
alter table train_e_private.lesson_progress drop constraint lesson_progress_pkey;
alter table train_e_private.lesson_progress add primary key(student_id,version_id,activity_id,cycle);
alter table train_e_private.coding_jobs add column cycle integer not null default 1;
alter table public.quiz_attempts add column cycle integer not null default 1;

create function train_e_private.set_activity_cycle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.cycle := train_e_private.activity_cycle(new.student_id,(to_jsonb(new)->>tg_argv[0])::uuid,new.activity_id);
  return new;
end;
$$;
create trigger stamp_quiz_cycle before insert on public.quiz_attempts
for each row execute function train_e_private.set_activity_cycle('course_version_id');
create trigger stamp_coding_cycle before insert on train_e_private.coding_jobs
for each row execute function train_e_private.set_activity_cycle('version_id');
create trigger stamp_lesson_cycle before insert on train_e_private.lesson_progress
for each row execute function train_e_private.set_activity_cycle('version_id');

create or replace function train_e_private.activity_complete(student uuid,version uuid,item jsonb)
returns boolean language sql stable set search_path = '' as $$
  with scope as (select (item->>'id')::uuid as activity,train_e_private.activity_cycle(student,version,(item->>'id')::uuid) as cycle)
  select case
    when item ? 'manual' then exists (select from train_e_private.assignment_submissions a
      where (a.student_id,a.version_id,a.activity_id,a.cycle) = (student,version,s.activity,s.cycle) and a.status = 'approved')
    when item ? 'evaluation' then exists (select from train_e_private.evaluation_attempts a
      where (a.student_id,a.version_id,a.activity_id,a.cycle) = (student,version,s.activity,s.cycle) and a.state = 'passed')
    when item->>'kind' = 'lesson' then exists (select from train_e_private.lesson_progress a
      where (a.student_id,a.version_id,a.activity_id,a.cycle) = (student,version,s.activity,s.cycle) and a.completed_at is not null)
    when item->>'kind' = 'coding' then exists (select from train_e_private.coding_jobs a
      where (a.student_id,a.version_id,a.activity_id,a.cycle) = (student,version,s.activity,s.cycle)
        and a.mode = 'submit' and a.evaluation_id is null and a.verdict = 'accepted')
    else exists (select from public.quiz_attempts a
      where (a.student_id,a.course_version_id,a.activity_id,a.cycle) = (student,version,s.activity,s.cycle)
        and jsonb_array_length(a.grade->'results') > 0
        and not exists (select from jsonb_array_elements(a.grade->'results') r where r->>'status' is distinct from 'correct'))
  end from scope s;
$$;

create function train_e_private.milestone_held(student uuid,version uuid,outline jsonb,target uuid)
returns boolean language sql stable set search_path = '' as $$
  with position as (
    select (m->>'id')::uuid as id,pos from jsonb_array_elements(outline) with ordinality milestones(m,pos)
  )
  select exists (
    select from position older join position target_row on target_row.id = target and older.pos < target_row.pos
    join train_e_private.milestone_interviews i on i.milestone_id = older.id
    where (i.student_id,i.version_id) = (student,version) and i.cycle > 1
      and i.cycle = train_e_private.milestone_cycle(student,version,older.id) and i.state <> 'passed'
  );
$$;

create or replace function train_e_private.level_open(student uuid,version uuid,outline jsonb,target uuid)
returns boolean language sql stable set search_path = '' as $$
  with levels as (select * from train_e_private.course_levels(outline))
  select exists (
    select from levels l where l.level_id = target
      and not train_e_private.milestone_held(student,version,outline,l.milestone_id)
      and not exists (select from levels prior where prior.level_order < l.level_order
        and not train_e_private.level_complete(student,version,prior.level_data))
  );
$$;

create function train_e_private.sync_interviews(student uuid,version uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into train_e_private.milestone_interviews(student_id,version_id,milestone_id,cycle,state,requested_at)
  select student,version,(m->>'id')::uuid,train_e_private.milestone_cycle(student,version,(m->>'id')::uuid),'pending',clock_timestamp()
  from public.course_versions v
  join public.enrollments e on (e.course_id,e.course_version_id,e.student_id) = (v.course_id,v.id,student)
  cross join lateral jsonb_array_elements(v.outline) m
  where v.id = version and not train_e_private.milestone_held(student,version,v.outline,(m->>'id')::uuid)
    and exists (select from jsonb_array_elements(m->'levels') l
      where train_e_private.level_open(student,version,v.outline,(l->>'id')::uuid))
    and not exists (select from jsonb_array_elements(m->'levels') l
      where not train_e_private.level_complete(student,version,l))
  on conflict (student_id,version_id,milestone_id,cycle) do update
    set state = 'pending',requested_at = excluded.requested_at
    where milestone_interviews.state = 'working';
end;
$$;

create function train_e_private.progress_interviews() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform train_e_private.sync_interviews(new.student_id,(to_jsonb(new)->>tg_argv[0])::uuid);
  return new;
end;
$$;
create trigger interview_after_lesson after update of completed_at on train_e_private.lesson_progress
for each row when (new.completed_at is not null and old.completed_at is null)
execute function train_e_private.progress_interviews('version_id');
create trigger interview_after_quiz after update of grade on public.quiz_attempts
for each row execute function train_e_private.progress_interviews('course_version_id');
create trigger interview_after_coding after update of verdict on train_e_private.coding_jobs
for each row when (new.mode = 'submit' and new.evaluation_id is null and new.verdict = 'accepted' and old.verdict is distinct from new.verdict)
execute function train_e_private.progress_interviews('version_id');
create trigger interview_after_assignment after update of status on train_e_private.assignment_submissions
for each row when (new.status = 'approved' and old.status is distinct from new.status)
execute function train_e_private.progress_interviews('version_id');
create trigger interview_after_evaluation after update of state on train_e_private.evaluation_attempts
for each row when (new.state = 'passed' and old.state is distinct from new.state)
execute function train_e_private.progress_interviews('version_id');

create function train_e_private.interview_view(i train_e_private.milestone_interviews) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',i.id,'cycle',i.cycle,'state',i.state,'requestedAt',i.requested_at,
    'scheduledAt',i.scheduled_at,'meeting',i.meeting,'feedback',i.feedback,'decidedAt',i.decided_at);
$$;

create function public.assign_course_interviewer(p_course uuid,p_interviewer uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not train_e_private.has_role('admin') or not train_e_private.has_role('interviewer',p_interviewer)
    then raise exception 'Admin and interviewer roles required' using errcode = '42501'; end if;
  insert into train_e_private.course_interviewers(course_id,interviewer) values (p_course,p_interviewer)
  on conflict (course_id) do update set interviewer = excluded.interviewer;
end;
$$;

create function public.interview_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not train_e_private.has_role('interviewer') then raise exception 'Interviewer role required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(train_e_private.interview_view(i) || jsonb_build_object(
    'email',m.email,'course',v.title,'milestone',node->>'title','held',train_e_private.milestone_held(i.student_id,v.id,v.outline,i.milestone_id))
    order by (i.state = 'pending') desc,i.requested_at)
    from train_e_private.course_interviewers a
    join public.course_versions v on v.course_id = a.course_id
    join train_e_private.milestone_interviews i on i.version_id = v.id
    join public.enrollments e on (e.course_id,e.course_version_id,e.student_id) = (v.course_id,v.id,i.student_id)
    join public.members m on m.id = i.student_id
    cross join lateral jsonb_array_elements(v.outline) node
    where a.interviewer = auth.uid() and node->>'id' = i.milestone_id::text and i.state <> 'working'),'[]'::jsonb);
end;
$$;

create function public.update_interview(p_id uuid,p_action text,p_scheduled_at timestamptz,p_meeting text,p_feedback text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i train_e_private.milestone_interviews%rowtype;
  snapshot public.course_versions%rowtype;
  course_id_value uuid;
begin
  if not train_e_private.has_role('interviewer') then raise exception 'Interviewer role required' using errcode = '42501'; end if;
  select r.* into i from train_e_private.milestone_interviews r join public.course_versions v on v.id = r.version_id
    join train_e_private.course_interviewers a on a.course_id = v.course_id and a.interviewer = auth.uid()
    where r.id = p_id;
  if not found then raise exception 'Interview unavailable' using errcode = '42501'; end if;
  select * into strict snapshot from public.course_versions where id = i.version_id;
  course_id_value := snapshot.course_id;
  perform from public.enrollments e
    where (e.student_id,e.course_id,e.course_version_id) = (i.student_id,course_id_value,i.version_id) for update;
  if not found then raise exception 'Interview enrollment unavailable' using errcode = '42501'; end if;
  perform from train_e_private.course_interviewers a
    where a.course_id = course_id_value and a.interviewer = auth.uid() for share;
  if not found then raise exception 'Interview unavailable' using errcode = '42501'; end if;
  select * into strict i from train_e_private.milestone_interviews where id = p_id for update;
  if (p_action = 'pass' and i.state = 'passed') or (p_action = 'fail' and i.state = 'failed') then
    return train_e_private.interview_view(i);
  end if;
  if i.state <> 'pending' or i.cycle <> train_e_private.milestone_cycle(i.student_id,i.version_id,i.milestone_id)
    or train_e_private.milestone_held(i.student_id,i.version_id,snapshot.outline,i.milestone_id)
    then raise exception 'Interview no longer active' using errcode = '40001'; end if;
  if p_action = 'schedule' then
    if p_scheduled_at is null or not isfinite(p_scheduled_at) or coalesce(length(btrim(p_meeting)),0) not between 1 and 1000
      then raise exception 'Enter a time and meeting details' using errcode = '22023'; end if;
    update train_e_private.milestone_interviews set scheduled_at = p_scheduled_at,meeting = btrim(p_meeting)
      where id = p_id returning * into i;
  elsif p_action in ('pass','fail') then
    if coalesce(length(btrim(p_feedback)),0) not between 1 and 8000 then
      raise exception 'Enter interview feedback' using errcode = '22023'; end if;
    update train_e_private.milestone_interviews set state = case when p_action = 'pass' then 'passed' else 'failed' end,
      feedback = btrim(p_feedback),decided_at = clock_timestamp(),decided_by = auth.uid() where id = p_id returning * into i;
    if p_action = 'fail' then
      insert into train_e_private.milestone_interviews(student_id,version_id,milestone_id,cycle,state)
        values (i.student_id,i.version_id,i.milestone_id,i.cycle + 1,'working');
    else
      perform train_e_private.sync_interviews(i.student_id,i.version_id);
    end if;
  else
    raise exception 'Unknown interview action' using errcode = '22023';
  end if;
  return train_e_private.interview_view(i);
end;
$$;

revoke all on function public.assign_course_interviewer(uuid,uuid),public.interview_queue(),
  public.update_interview(uuid,text,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.assign_course_interviewer(uuid,uuid),public.interview_queue(),
  public.update_interview(uuid,text,timestamptz,text,text) to authenticated;

create or replace function train_e_private.complete_lessons(student uuid, version uuid, target_level uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  entry record;
  completed_id uuid;
begin
  for entry in
    select p.activity_id, a as lesson, l.level_data->'activities' as items, v.course_id, v.title
    from train_e_private.lesson_progress p
    join public.course_versions v on v.id = p.version_id
    cross join lateral train_e_private.course_levels(v.outline) l
    cross join lateral jsonb_array_elements(l.level_data->'activities') a
    where p.student_id = student and p.version_id = version and p.completed_at is null
      and p.cycle = train_e_private.activity_cycle(student,version,p.activity_id)
      and l.level_id = target_level and a->>'id' = p.activity_id::text
  loop
    if exists (
      select from jsonb_array_elements(coalesce(entry.lesson->'exercises','[]'::jsonb)) x
      join lateral jsonb_array_elements(entry.items) a on a->>'id' = x->>'activityId'
      where x->>'required' = 'true' and not train_e_private.activity_complete(student,version,a)
    ) then continue; end if;
    update train_e_private.lesson_progress p set completed_at = clock_timestamp()
    where (p.student_id,p.version_id,p.activity_id) = (student,version,entry.activity_id)
      and p.cycle = train_e_private.activity_cycle(student,version,entry.activity_id)
      and p.completed_at is null returning p.id into completed_id;
    if found then
      perform train_e_private.record_xp_award(student,entry.course_id,version,target_level,entry.activity_id,
        'activity','lesson',completed_id,entry.title,entry.lesson->>'title',
        coalesce((entry.lesson->>'xp')::int,0));
    end if;
  end loop;
end;
$$;

create or replace function public.student_finish_lesson(p_course uuid,p_level uuid,p_activity uuid,p_mode text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  pinned uuid;
  lesson jsonb;
  finished boolean;
begin
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select version_id,activity into pinned,lesson from train_e_private.open_activity(p_course,p_level,p_activity);
  if pinned is null or lesson->>'kind' is distinct from 'lesson'
    or p_mode is distinct from coalesce(lesson->>'finishMode','button')
    then raise exception 'Lesson finish is unavailable' using errcode = '42501'; end if;
  insert into train_e_private.lesson_progress (student_id,version_id,activity_id)
    values (auth.uid(),pinned,p_activity) on conflict do nothing;
  perform train_e_private.complete_lessons(auth.uid(),pinned,p_level);
  select completed_at is not null into finished from train_e_private.lesson_progress
  where (student_id,version_id,activity_id) = (auth.uid(),pinned,p_activity)
    and cycle = train_e_private.activity_cycle(auth.uid(),pinned,p_activity);
  return jsonb_build_object('completed',finished);
end;
$$;

create or replace function train_e_private.reconcile_quiz_lessons() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.cycle <> train_e_private.activity_cycle(new.student_id,new.course_version_id,new.activity_id) then return new; end if;
  perform from public.enrollments where student_id = new.student_id and course_id = new.course_id for update;
  if found then perform train_e_private.complete_lessons(new.student_id,new.course_version_id,new.level_id); end if;
  return new;
end;
$$;

create or replace function train_e_private.reconcile_coding_lessons() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.evaluation_id is not null or new.cycle <> train_e_private.activity_cycle(new.student_id,new.version_id,new.activity_id) then return new; end if;
  perform from public.enrollments e join public.course_versions v on v.course_id = e.course_id
  where e.student_id = new.student_id and v.id = new.version_id for update of e;
  if found then perform train_e_private.complete_lessons(new.student_id,new.version_id,new.level_id); end if;
  return new;
end;
$$;

create or replace function public.student_course(p_course uuid,p_level text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  student uuid := auth.uid();
  pinned uuid;
  snapshot public.course_versions%rowtype;
  requested record;
  course_map jsonb;
  course_complete boolean;
begin
  select e.course_version_id into pinned from public.enrollments e
  where e.student_id = student and e.course_id = p_course and train_e_private.has_role('student');
  if not found then return null; end if;
  if pinned is null then
    if p_level is not null then return null; end if;
    return jsonb_build_object('version',null);
  end if;
  select * into snapshot from public.course_versions where id = pinned and course_id = p_course;
  if p_level is not null then
    select * into requested from train_e_private.course_levels(snapshot.outline) l
    where l.level_id::text = p_level;
    if not found or not train_e_private.level_open(student,pinned,snapshot.outline,requested.level_id) then return null; end if;
    return jsonb_build_object('title',requested.level_data->'title','courseTitle',snapshot.title,'version',snapshot.number,
      'activities',train_e_private.student_level_activities(requested.level_data->'activities',true,student,pinned));
  end if;
  perform train_e_private.sync_interviews(student,pinned);
  with levels as (
    select *,train_e_private.level_complete(student,pinned,level_data) as done
    from train_e_private.course_levels(snapshot.outline)
  ), access as (
    select *,coalesce(bool_and(done) over (order by level_order rows between unbounded preceding and 1 preceding),true)
      and not train_e_private.milestone_held(student,pinned,snapshot.outline,milestone_id) as opened
    from levels
  )
  select jsonb_agg(jsonb_build_object('id',m->'id','title',m->'title',
    'interviews',coalesce((select jsonb_agg(train_e_private.interview_view(i) order by i.cycle desc)
      from train_e_private.milestone_interviews i where (i.student_id,i.version_id,i.milestone_id) = (student,pinned,(m->>'id')::uuid)),'[]'::jsonb),
    'levels',coalesce((
    select jsonb_agg(jsonb_build_object('id',l.level_id,'title',l.level_data->'title','open',l.opened,
      'completed',l.done,'held',train_e_private.milestone_held(student,pinned,snapshot.outline,l.milestone_id),
      'activities',train_e_private.student_level_activities(l.level_data->'activities',l.opened,student,pinned)) order by l.level_order)
    from access l where l.milestone_id::text = m->>'id'
  ),'[]'::jsonb)) order by pos) into course_map
  from jsonb_array_elements(snapshot.outline) with ordinality milestones(m,pos);
  select jsonb_array_length(snapshot.outline) > 0 and not exists (
    select from jsonb_array_elements(snapshot.outline) m where not exists (
      select from train_e_private.milestone_interviews i
      where (i.student_id,i.version_id,i.milestone_id) = (student,pinned,(m->>'id')::uuid)
        and i.cycle = train_e_private.milestone_cycle(student,pinned,i.milestone_id) and i.state = 'passed'
    )
  ) into course_complete;
  return jsonb_build_object('title',snapshot.title,'version',snapshot.number,'completed',course_complete,'milestones',coalesce(course_map,'[]'::jsonb));
end;
$$;

create or replace function train_e_private.student_level_activities(items jsonb,opened boolean,student uuid,version uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(s || jsonb_build_object('completed',train_e_private.activity_complete(student,version,a))
    || case when not opened then '{}'::jsonb
      else jsonb_build_object('progress',train_e_private.activity_status(student,version,a),
        'cycle',train_e_private.activity_cycle(student,version,(a->>'id')::uuid)) ||
      case
        when a->>'kind' = 'lesson' then jsonb_strip_nulls(jsonb_build_object(
          'xp',a->'xp','finishMode',a->'finishMode','exercises',a->'exercises',
          'finishRequested',exists (select from train_e_private.lesson_progress p
            where (p.student_id,p.version_id,p.activity_id) = (student,version,(a->>'id')::uuid)
              and p.cycle = train_e_private.activity_cycle(student,version,p.activity_id))
        ))
        when a ? 'manual' then jsonb_build_object('manual',a->'manual',
          'submissions',train_e_private.assignment_history(student,version,(a->>'id')::uuid))
        when a ? 'evaluation' then jsonb_build_object('evaluation',train_e_private.evaluation_safe(a))
        else '{}'::jsonb end end order by pos),'[]'::jsonb)
  from jsonb_array_elements(items) with ordinality original(a,pos)
  join jsonb_array_elements(train_e_private.student_safe_activities(items,opened)) with ordinality safe(s,sp) on sp = pos;
$$;

create or replace function public.student_initial_assessment(p_course uuid,p_level uuid,p_activity uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',a.id,'answers',a.answers,'grade',a.grade)
  from train_e_private.open_activity(p_course,p_level,p_activity) scope
  join public.quiz_attempts a on a.student_id = auth.uid() and a.course_version_id = scope.version_id
    and a.activity_id = p_activity and a.level_id = p_level
    and a.cycle = train_e_private.activity_cycle(a.student_id,a.course_version_id,a.activity_id)
  order by a.submitted_at,a.id limit 1;
$$;

commit;
