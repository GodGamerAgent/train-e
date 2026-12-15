begin;

alter function train_e_private.validate_course_structure(jsonb, boolean)
  rename to validate_course_structure_before_interactive;

create function train_e_private.validate_course_structure(outline jsonb, publishing boolean)
returns void language plpgsql immutable set search_path = ''
as $$
declare
  normalized jsonb := outline;
  item record;
begin
  if jsonb_typeof(outline) is distinct from 'array' or octet_length(outline::text) > 1000000 then
    raise exception 'Invalid course outline' using errcode = '22023';
  end if;

  for item in
    select array[(mi-1)::text, 'levels', (li-1)::text, 'activities', (ai-1)::text,
      'blocks', (bi-1)::text, 'type'] as path, b->'files' as files, a->>'kind' as activity_kind
    from jsonb_array_elements(outline) with ordinality milestones(m, mi)
    cross join lateral jsonb_array_elements(m->'levels') with ordinality levels(l, li)
    cross join lateral jsonb_array_elements(l->'activities') with ordinality activities(a, ai)
    cross join lateral jsonb_array_elements(a->'blocks') with ordinality blocks(b, bi)
    where b->>'type' = 'interactive'
  loop
    if item.activity_kind is distinct from 'lesson'
      or jsonb_typeof(item.files) is distinct from 'object'
      or exists (select from unnest(array['html', 'css', 'js']) src(name)
        where jsonb_typeof(item.files->src.name) is distinct from 'string'
          or length(item.files->>src.name) > 40000)
    then raise exception 'Invalid interactive lesson block' using errcode = '22023'; end if;

    -- Validate the surrounding outline with the existing rules while keeping the stored files intact.
    normalized := jsonb_set(normalized, item.path, to_jsonb('html'::text));
  end loop;

  perform train_e_private.validate_course_structure_before_interactive(normalized, publishing);
end;
$$;

revoke all on function train_e_private.validate_course_structure(jsonb, boolean) from public, anon, authenticated;

commit;
