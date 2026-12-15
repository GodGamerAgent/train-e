begin;

create function train_e_private.activity_cycle(student uuid, version uuid, activity uuid)
returns integer language sql stable set search_path = '' as $$ select 1 $$;

create table train_e_private.assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.members(id) on delete cascade,
  version_id uuid not null references public.course_versions(id) on delete cascade,
  level_id uuid not null,
  activity_id uuid not null,
  cycle integer not null,
  evidence text not null,
  repository text not null,
  status text not null default 'pending' check (status in ('pending','changes_requested','approved')),
  feedback text,
  reviewer uuid references public.members(id) on delete set null,
  submitted_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz
);
create index assignment_submissions_activity_idx on train_e_private.assignment_submissions
  (student_id,version_id,activity_id,cycle,submitted_at desc);
create unique index assignment_submissions_open_idx on train_e_private.assignment_submissions
  (student_id,version_id,activity_id,cycle) where status in ('pending','approved');

alter table public.xp_awards drop constraint xp_awards_source_kind_check;
alter table public.xp_awards add constraint xp_awards_source_kind_check
  check (source_kind in ('assessment','coding','lesson','assignment','test'));

alter function train_e_private.validate_outline(jsonb,boolean) rename to validate_outline_before_assignments;
create function train_e_private.validate_outline(outline jsonb,publishing boolean)
returns void language plpgsql set search_path = '' as $$
begin
  perform train_e_private.validate_outline_before_assignments(outline,publishing);
  if exists (
    select from train_e_private.course_levels(outline) l
    cross join lateral jsonb_array_elements(l.level_data->'activities') a
    where a ? 'manual' and (
      a->>'kind' <> 'assignment' or a ? 'assessment'
      or jsonb_typeof(a->'manual') is distinct from 'object'
      or jsonb_typeof(a->'manual'->'brief') is distinct from 'string'
      or jsonb_typeof(a->'manual'->'rubric') is distinct from 'string'
      or length(a->'manual'->>'brief') > 8000 or length(a->'manual'->>'rubric') > 8000
      or (publishing and (btrim(a->'manual'->>'brief') = '' or btrim(a->'manual'->>'rubric') = ''))
      or jsonb_typeof(a->'manual'->'xp') is distinct from 'number'
      or not coalesce(a->'manual'->>'xp' ~ '^(1000|[0-9]{1,3})$',false)
    )
  ) then raise exception 'Enter a brief, rubric, and XP for the manual assignment' using errcode = '22023'; end if;
end;
$$;

alter function train_e_private.activity_complete(uuid,uuid,jsonb) rename to core_activity_complete;
create function train_e_private.activity_complete(student uuid,version uuid,item jsonb)
returns boolean language sql stable set search_path = '' as $$
  select case when item ? 'manual' then exists (
    select from train_e_private.assignment_submissions s
    where (s.student_id,s.version_id,s.activity_id) = (student,version,(item->>'id')::uuid)
      and s.cycle = train_e_private.activity_cycle(student,version,s.activity_id)
      and s.status = 'approved'
  ) else train_e_private.core_activity_complete(student,version,item) end;
$$;
-- Rebind functions that may hold a dependency on the renamed completion function.
create or replace function train_e_private.level_complete(student uuid,version uuid,level_data jsonb)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select from jsonb_array_elements(level_data->'activities') a
    where a->>'required' = 'true' and not train_e_private.activity_complete(student,version,a)
  );
$$;

create function train_e_private.assignment_history(student uuid,version uuid,activity uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) - 'student_id' - 'version_id' - 'reviewer' order by s.submitted_at desc),'[]'::jsonb)
  from (select * from train_e_private.assignment_submissions a
        where (a.student_id,a.version_id,a.activity_id) = (student,version,activity)
          and a.cycle = train_e_private.activity_cycle(student,version,activity)
        order by a.submitted_at desc limit 30) s;
$$;

create or replace function train_e_private.student_level_activities(items jsonb,opened boolean,student uuid,version uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(s || jsonb_build_object('completed',train_e_private.activity_complete(student,version,a))
    || case
      when opened and a->>'kind' = 'lesson' then jsonb_strip_nulls(jsonb_build_object(
        'xp',a->'xp','finishMode',a->'finishMode','exercises',a->'exercises',
        'finishRequested',exists (select from train_e_private.lesson_progress p
          where (p.student_id,p.version_id,p.activity_id) = (student,version,(a->>'id')::uuid))
      ))
      when opened and a ? 'manual' then jsonb_build_object('manual',a->'manual',
        'submissions',train_e_private.assignment_history(student,version,(a->>'id')::uuid))
      else '{}'::jsonb end order by pos),'[]'::jsonb)
  from jsonb_array_elements(items) with ordinality original(a,pos)
  join jsonb_array_elements(train_e_private.student_safe_activities(items,opened)) with ordinality safe(s,sp) on sp = pos;
$$;

create function public.submit_manual_assignment(p_course uuid,p_level uuid,p_activity uuid,p_id uuid,p_evidence text,p_repository text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope record;
  cycle_number integer;
  prior train_e_private.assignment_submissions%rowtype;
begin
  if p_id is null or coalesce(length(p_evidence),8001) > 8000
    or coalesce(length(p_repository),2049) > 2048
    or (btrim(p_evidence) = '' and btrim(p_repository) = '')
    or (p_repository <> '' and p_repository !~ '^https?://[^[:space:]]+$')
    then raise exception 'Enter evidence or an HTTP(S) repository link' using errcode = '22023'; end if;
  perform from public.enrollments where student_id = auth.uid() and course_id = p_course for update;
  select * into scope from train_e_private.open_activity(p_course,p_level,p_activity);
  if not found or not (scope.activity ? 'manual') then raise exception 'Assignment unavailable' using errcode = '42501'; end if;
  cycle_number := train_e_private.activity_cycle(auth.uid(),scope.version_id,p_activity);
  select * into prior from train_e_private.assignment_submissions where id = p_id;
  if found then
    if (prior.student_id,prior.version_id,prior.activity_id,prior.cycle,prior.evidence,prior.repository)
      is distinct from (auth.uid(),scope.version_id,p_activity,cycle_number,p_evidence,p_repository)
      then raise exception 'Submission identifier already used' using errcode = '22023'; end if;
  else
    insert into train_e_private.assignment_submissions
      (id,student_id,version_id,level_id,activity_id,cycle,evidence,repository)
      values (p_id,auth.uid(),scope.version_id,p_level,p_activity,cycle_number,p_evidence,p_repository);
  end if;
  return train_e_private.assignment_history(auth.uid(),scope.version_id,p_activity);
end;
$$;

create function public.instructor_assignment_reviews(p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not train_e_private.can_instruct(p_course) then raise exception 'Course access required' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(rows order by (rows.status = 'pending') desc,rows.submitted_at desc) from (
      select s.id,s.evidence,s.repository,s.status,s.feedback,s.submitted_at,s.reviewed_at,m.email,
        a->>'title' as title,a->'manual'->>'rubric' as rubric
      from train_e_private.assignment_submissions s
      join public.course_versions v on v.id = s.version_id and v.course_id = p_course
      join public.members m on m.id = s.student_id
      join public.enrollments e on (e.student_id,e.course_id) = (s.student_id,p_course)
      cross join lateral train_e_private.course_levels(v.outline) l
      cross join lateral jsonb_array_elements(l.level_data->'activities') a
      where e.course_version_id = s.version_id and l.level_id = s.level_id and a->>'id' = s.activity_id::text
        and s.cycle = train_e_private.activity_cycle(s.student_id,s.version_id,s.activity_id)
      order by (s.status = 'pending') desc,s.submitted_at desc limit 200
    ) rows),'[]'::jsonb);
end;
$$;

create function public.review_manual_assignment(p_course uuid,p_id uuid,p_status text,p_feedback text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  submission train_e_private.assignment_submissions%rowtype;
  item jsonb;
  snapshot public.course_versions%rowtype;
begin
  if not train_e_private.can_instruct(p_course) then raise exception 'Course access required' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('approved','changes_requested')
    or coalesce(length(p_feedback),8001) > 8000 or (p_status = 'changes_requested' and btrim(p_feedback) = '')
    then raise exception 'Enter feedback when requesting changes' using errcode = '22023'; end if;
  select s.* into submission from train_e_private.assignment_submissions s
    join public.course_versions v on v.id = s.version_id and v.course_id = p_course where s.id = p_id;
  if not found then raise exception 'Submission unavailable' using errcode = '42501'; end if;
  perform from public.enrollments e where (e.student_id,e.course_id,e.course_version_id) =
    (submission.student_id,p_course,submission.version_id) for update;
  if not found or submission.cycle <> train_e_private.activity_cycle(submission.student_id,submission.version_id,submission.activity_id)
    then raise exception 'Submission no longer active' using errcode = '42501'; end if;
  select * into strict submission from train_e_private.assignment_submissions where id = p_id for update;
  if submission.status = p_status and submission.feedback = p_feedback then return; end if;
  if submission.status <> 'pending' then raise exception 'Submission already reviewed' using errcode = '40001'; end if;
  select * into strict snapshot from public.course_versions where id = submission.version_id;
  select a into item from train_e_private.course_levels(snapshot.outline) l
    cross join lateral jsonb_array_elements(l.level_data->'activities') a
    where l.level_id = submission.level_id and a->>'id' = submission.activity_id::text;
  update train_e_private.assignment_submissions set status = p_status,feedback = p_feedback,
    reviewer = auth.uid(),reviewed_at = clock_timestamp() where id = p_id;
  if p_status = 'approved' then
    perform train_e_private.record_xp_award(submission.student_id,p_course,submission.version_id,submission.level_id,
      submission.activity_id,'activity','assignment',p_id,snapshot.title,item->>'title',(item->'manual'->>'xp')::integer);
  end if;
end;
$$;

revoke all on function public.submit_manual_assignment(uuid,uuid,uuid,uuid,text,text),
  public.instructor_assignment_reviews(uuid),public.review_manual_assignment(uuid,uuid,text,text)
from public,anon,authenticated;
grant execute on function public.submit_manual_assignment(uuid,uuid,uuid,uuid,text,text),
  public.instructor_assignment_reviews(uuid),public.review_manual_assignment(uuid,uuid,text,text) to authenticated;

commit;
