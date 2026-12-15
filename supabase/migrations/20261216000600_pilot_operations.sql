begin;

create function public.enroll_roster_member(p_course uuid,p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare person uuid;
begin
  if not train_e_private.has_role('admin') then raise exception 'Administrator required' using errcode = '42501'; end if;
  select id into person from public.members where email = lower(btrim(p_email));
  if person is null then raise exception 'Invite the student first' using errcode = '22023'; end if;
  insert into public.member_roles(member_id,role) values (person,'student') on conflict do nothing;
  insert into public.enrollments(course_id,student_id) values (p_course,person) on conflict do nothing;
end;
$$;

create function public.record_roster_operation(p_operation text,p_course uuid,p_success integer,p_failed integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not train_e_private.has_role('admin') then raise exception 'Administrator required' using errcode = '42501'; end if;
  if not coalesce(p_operation in ('roster_import','invitation_resend'),false)
    or p_success is null or p_failed is null or p_success not between 0 and 50 or p_failed not between 0 and 50
    then raise exception 'Invalid operation summary' using errcode = '22023'; end if;
  insert into train_e_private.operational_events(actor,course_id,operation,detail)
    values (auth.uid(),p_course,p_operation,jsonb_build_object('succeeded',p_success,'failed',p_failed));
end;
$$;

create function train_e_private.audit_interview() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into train_e_private.operational_events(actor,course_id,operation,detail)
    select auth.uid(),v.course_id,case when new.state = 'pending' then 'interview_scheduled' else 'interview_' || new.state end,
      jsonb_build_object('interviewId',new.id,'cycle',new.cycle)
    from public.course_versions v where v.id = new.version_id;
  return new;
end;
$$;
create trigger audit_interview after update of state,scheduled_at,meeting on train_e_private.milestone_interviews
for each row when (new.state in ('pending','passed','failed') and
  (new.state is distinct from old.state or new.scheduled_at is distinct from old.scheduled_at or new.meeting is distinct from old.meeting))
execute function train_e_private.audit_interview();

create function public.admin_operational_events() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not train_e_private.has_role('admin') then raise exception 'Administrator required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(q order by q.created_at desc) from (
    select e.id,e.operation,e.created_at,e.detail,m.email,c.title
    from train_e_private.operational_events e
    left join public.members m on m.id = e.actor left join public.courses c on c.id = e.course_id
    order by e.created_at desc,e.id desc limit 100
  ) q),'[]'::jsonb);
end;
$$;

create function public.course_progress_report(p_course uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (train_e_private.has_role('admin') or train_e_private.can_instruct(p_course))
    then raise exception 'Course access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(row_data order by row_data.email) from (
    select m.email,v.number as version,
      (select count(*) from train_e_private.course_levels(v.outline) l) as levels,
      (select count(*) from train_e_private.course_levels(v.outline) l
        where train_e_private.level_complete(e.student_id,v.id,l.level_data)) as completed,
      (select count(*) from train_e_private.milestone_interviews i
        where (i.student_id,i.version_id) = (e.student_id,v.id) and i.state = 'pending') as interviews,
      (select count(*) from train_e_private.assignment_submissions a
        where (a.student_id,a.version_id) = (e.student_id,v.id) and a.status = 'pending'
          and a.cycle = train_e_private.activity_cycle(e.student_id,v.id,a.activity_id)) as reviews
    from public.enrollments e join public.members m on m.id = e.student_id
    left join public.course_versions v on (v.course_id,v.id) = (e.course_id,e.course_version_id)
    where e.course_id = p_course order by m.email offset greatest(0,coalesce(p_offset,0)) limit 50
  ) row_data),'[]'::jsonb);
end;
$$;

revoke all on function public.enroll_roster_member(uuid,text),public.record_roster_operation(text,uuid,integer,integer),
  public.admin_operational_events(),public.course_progress_report(uuid,integer) from public,anon,authenticated;
grant execute on function public.enroll_roster_member(uuid,text),public.record_roster_operation(text,uuid,integer,integer),
  public.admin_operational_events(),public.course_progress_report(uuid,integer) to authenticated;

commit;
