begin;

create table train_e_private.instructor_tool_credentials (
  instructor_id uuid primary key references public.members(id) on delete cascade,
  digest text not null unique check (digest ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null
);

create table train_e_private.operational_events (
  id bigint generated always as identity primary key,
  actor uuid references public.members(id) on delete set null,
  course_id uuid references public.courses(id) on delete cascade,
  operation text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);

create function public.configure_instructor_tools(p_digest text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not train_e_private.has_role('instructor') then raise exception 'Instructor role required' using errcode = '42501'; end if;
  if p_digest is null then
    delete from train_e_private.instructor_tool_credentials where instructor_id = auth.uid();
  else
    insert into train_e_private.instructor_tool_credentials(instructor_id,digest,expires_at)
      values (auth.uid(),p_digest,clock_timestamp() + interval '30 days')
      on conflict (instructor_id) do update set digest = excluded.digest,expires_at = excluded.expires_at;
  end if;
  insert into train_e_private.operational_events(actor,operation)
    values (auth.uid(),case when p_digest is null then 'instructor_tools_revoked' else 'instructor_tools_rotated' end);
end;
$$;

create function public.instructor_draft_tool(p_digest text,p_operation text,p_slug text default null,
  p_revision integer default null,p_outline jsonb default null,p_tool text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  instructor uuid;
  course record;
  result jsonb;
begin
  select instructor_id into instructor from train_e_private.instructor_tool_credentials
    where digest = p_digest and expires_at > clock_timestamp() for share;
  if not found or not train_e_private.has_role('instructor',instructor)
    then raise exception 'Invalid or expired instructor token' using errcode = '28000'; end if;
  if p_operation = 'authenticate' then return '{}'::jsonb; end if;
  if p_operation = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('slug',c.slug,'title',d.working_title,'revision',d.revision,
      'levels',coalesce((select jsonb_agg(jsonb_build_object('id',l.level_id,'title',l.level_data->>'title'))
        from train_e_private.course_levels(d.outline) l),'[]'::jsonb))
      order by d.working_title)
      from public.instructor_assignments a join public.courses c on c.id = a.course_id
      join public.course_drafts d on d.course_id = c.id where a.instructor_id = instructor),'[]'::jsonb);
  end if;
  select c.id,c.slug,d.working_title,d.revision,d.outline into course
    from public.courses c join public.course_drafts d on d.course_id = c.id
    join public.instructor_assignments a on a.course_id = c.id and a.instructor_id = instructor where c.slug = p_slug;
  if not found then raise exception 'Assigned draft unavailable' using errcode = '42501'; end if;
  if p_operation = 'read' then
    return jsonb_build_object('title',course.working_title,'revision',course.revision,'outline',course.outline);
  end if;
  if p_operation <> 'save' or p_tool is null or p_tool not in ('save_lesson_draft','attach_exercises')
    then raise exception 'Unsupported draft operation' using errcode = '22023'; end if;
  perform set_config('request.jwt.claim.sub',instructor::text,true);
  result := public.edit_course_draft(course.id,p_revision,course.working_title,p_outline,false);
  insert into train_e_private.operational_events(actor,course_id,operation,detail)
    values (instructor,course.id,p_tool,jsonb_build_object('revision',result->'revision'));
  return result;
end;
$$;

revoke all on function public.configure_instructor_tools(text),
  public.instructor_draft_tool(text,text,text,integer,jsonb,text) from public,anon,authenticated;
grant execute on function public.configure_instructor_tools(text) to authenticated;
grant execute on function public.instructor_draft_tool(text,text,text,integer,jsonb,text) to service_role;

commit;
