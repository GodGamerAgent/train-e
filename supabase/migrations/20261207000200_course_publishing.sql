begin;

alter table public.course_drafts
  add column outline jsonb,
  add column revision integer not null default 0 check (revision >= 0);
revoke update (working_title) on public.course_drafts from authenticated;
drop policy draft_update on public.course_drafts;

create table public.course_versions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  number integer not null check (number > 0),
  draft_revision integer not null,
  title text not null,
  outline jsonb not null,
  published_at timestamptz not null default now(),
  unique (course_id, id),
  unique (course_id, number),
  unique (course_id, draft_revision)
);
alter table public.course_versions enable row level security;
revoke all on public.course_versions from public, anon, authenticated, service_role;
grant select on public.course_versions to authenticated, service_role;
create policy versions_instructor_read on public.course_versions for select to authenticated
using (train_e_private.can_instruct(course_id));

alter table public.courses add column published_version_id uuid;
alter table public.courses add foreign key (id, published_version_id)
  references public.course_versions(course_id, id);

alter table public.enrollments add column course_version_id uuid;
alter table public.enrollments add foreign key (course_id, course_version_id)
  references public.course_versions(course_id, id);
revoke insert on public.enrollments from authenticated;
grant insert (student_id, course_id) on public.enrollments to authenticated;

create function train_e_private.pin_enrollment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select published_version_id into new.course_version_id
  from public.courses where id = new.course_id for update;
  return new;
end;
$$;
revoke all on function train_e_private.pin_enrollment() from public, anon, authenticated;
create trigger train_e_pin_enrollment before insert on public.enrollments
for each row execute function train_e_private.pin_enrollment();

create function train_e_private.valid_outline_node(node jsonb, seen text[]) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(node) = 'object'
    and node->>'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and not (node->>'id' = any(seen))
    and jsonb_typeof(node->'title') = 'string'
    and length(btrim(node->>'title')) between 1 and 160,
    false
  );
$$;

create function train_e_private.validate_outline(outline jsonb, publishing boolean) returns void
language plpgsql immutable set search_path = ''
as $$
declare
  milestone jsonb;
  level jsonb;
  activity jsonb;
  seen text[] := '{}';
begin
  if jsonb_typeof(outline) is distinct from 'array' or octet_length(outline::text) > 100000 then
    raise exception 'Invalid course outline' using errcode = '22023';
  end if;
  if jsonb_array_length(outline) > 12 or (publishing and jsonb_array_length(outline) = 0) then
    raise exception 'Invalid milestone count' using errcode = '22023';
  end if;
  for milestone in select value from jsonb_array_elements(outline) loop
    if not train_e_private.valid_outline_node(milestone, seen)
      or jsonb_typeof(milestone->'levels') is distinct from 'array' then
      raise exception 'Invalid milestone' using errcode = '22023';
    end if;
    seen := array_append(seen, milestone->>'id');
    if jsonb_array_length(milestone->'levels') > 24
      or (publishing and jsonb_array_length(milestone->'levels') = 0) then
      raise exception 'Invalid level count' using errcode = '22023';
    end if;
    for level in select value from jsonb_array_elements(milestone->'levels') loop
      if not train_e_private.valid_outline_node(level, seen)
        or jsonb_typeof(level->'activities') is distinct from 'array' then
        raise exception 'Invalid level' using errcode = '22023';
      end if;
      seen := array_append(seen, level->>'id');
      if jsonb_array_length(level->'activities') > 24 then
        raise exception 'Invalid activity count' using errcode = '22023';
      end if;
      for activity in select value from jsonb_array_elements(level->'activities') loop
        if not train_e_private.valid_outline_node(activity, seen)
          or not coalesce(activity->>'kind' in ('lesson', 'practice', 'assignment', 'test'), false)
          or jsonb_typeof(activity->'required') is distinct from 'boolean' then
          raise exception 'Invalid activity' using errcode = '22023';
        end if;
        seen := array_append(seen, activity->>'id');
      end loop;
    end loop;
  end loop;
end;
$$;
revoke all on function train_e_private.valid_outline_node(jsonb, text[]), train_e_private.validate_outline(jsonb, boolean) from public, anon, authenticated;

create function public.edit_course_draft(
  p_course uuid, p_revision integer, p_title text, p_outline jsonb, p_publish boolean
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  draft public.course_drafts%rowtype;
  current_version uuid;
  new_version uuid;
  version_number integer;
begin
  if not train_e_private.can_instruct(p_course) then
    raise exception 'Course access required' using errcode = '42501';
  end if;
  select published_version_id into current_version from public.courses where id = p_course for update;
  if not train_e_private.can_instruct(p_course) then
    raise exception 'Course access required' using errcode = '42501';
  end if;
  select * into draft from public.course_drafts where course_id = p_course for update;
  if not found or draft.revision is distinct from p_revision then
    raise exception 'Draft revision changed' using errcode = '40001';
  end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 160 or p_publish is null then
    raise exception 'Invalid course title' using errcode = '22023';
  end if;
  perform train_e_private.validate_outline(p_outline, p_publish);
  if draft.working_title is distinct from btrim(p_title) or draft.outline is distinct from p_outline then
    update public.course_drafts set working_title = btrim(p_title), outline = p_outline, revision = revision + 1
    where course_id = p_course returning * into draft;
  end if;

  if p_publish then
    select id, number into new_version, version_number
    from public.course_versions where course_id = p_course and draft_revision = draft.revision;
    if not found then
      select coalesce(max(number), 0) + 1 into version_number
      from public.course_versions where course_id = p_course;
      insert into public.course_versions (course_id, number, draft_revision, title, outline)
      values (p_course, version_number, draft.revision, draft.working_title, draft.outline)
      returning id into new_version;
      update public.courses set published_version_id = new_version where id = p_course;
      if current_version is null then
        update public.enrollments set course_version_id = new_version
        where course_id = p_course and course_version_id is null;
      end if;
    end if;
  end if;
  return jsonb_build_object('revision', draft.revision, 'publishedVersion', version_number);
end;
$$;

create function public.student_catalog() returns table (slug text, title text, version integer)
language sql stable security definer set search_path = ''
as $$
  select c.slug, coalesce(v.title, c.title), v.number
  from public.enrollments e
  join public.courses c on c.id = e.course_id
  left join public.course_versions v on (v.course_id, v.id) = (e.course_id, e.course_version_id)
  where e.student_id = auth.uid() and train_e_private.has_role('student')
  order by 2, 1;
$$;

create function public.student_course(p_course uuid, p_level text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  pinned uuid;
  snapshot public.course_versions%rowtype;
  first_level jsonb;
  map jsonb;
begin
  select course_version_id into pinned from public.enrollments
  where student_id = auth.uid() and course_id = p_course and train_e_private.has_role('student');
  if not found then return null; end if;
  if pinned is null then
    if p_level is not null then return null; end if;
    return jsonb_build_object('version', null);
  end if;
  select * into snapshot from public.course_versions where id = pinned;
  first_level := snapshot.outline->0->'levels'->0;
  if p_level is not null then
    if first_level->>'id' is distinct from p_level then return null; end if;
    return jsonb_build_object(
      'title', first_level->>'title', 'courseTitle', snapshot.title, 'version', snapshot.number,
      'activities', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', a->>'id', 'title', a->>'title', 'kind', a->>'kind', 'required', a->'required'
        ) order by position), '[]'::jsonb)
        from jsonb_array_elements(first_level->'activities') with ordinality x(a, position)
      )
    );
  end if;
  select jsonb_agg(jsonb_build_object(
    'id', m->>'id', 'title', m->>'title',
    'levels', (
      select jsonb_agg(jsonb_build_object(
        'id', l->>'id', 'title', l->>'title', 'open', m_pos = 1 and l_pos = 1
      ) order by l_pos)
      from jsonb_array_elements(m->'levels') with ordinality levels(l, l_pos)
    )
  ) order by m_pos) into map
  from jsonb_array_elements(snapshot.outline) with ordinality milestones(m, m_pos);
  return jsonb_build_object('title', snapshot.title, 'version', snapshot.number, 'milestones', map);
end;
$$;

revoke all on function public.edit_course_draft(uuid, integer, text, jsonb, boolean), public.student_catalog(), public.student_course(uuid, text) from public, anon, authenticated;
grant execute on function public.edit_course_draft(uuid, integer, text, jsonb, boolean), public.student_catalog(), public.student_course(uuid, text) to authenticated;

commit;
