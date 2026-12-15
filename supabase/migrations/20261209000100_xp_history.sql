begin;

-- Align existing installations with the original ledger migration for new installs.
alter table public.xp_awards drop constraint xp_awards_xp_check;
alter table public.xp_awards add constraint xp_awards_xp_check check (xp > 0);

create function public.student_xp_history(p_before uuid default null)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with page as (
    select a.id, a.course_id, a.course_title, a.activity_id, a.activity_title,
      a.source_kind, a.xp, a.hint_xp_deduction, a.awarded_at
    from public.xp_awards a
    where a.student_id = (select auth.uid())
      and (p_before is null or (a.awarded_at, a.id) < (
        select b.awarded_at, b.id from public.xp_awards b
        where b.student_id = (select auth.uid()) and b.id = p_before
      ))
    order by a.awarded_at desc, a.id desc limit 26
  )
  select jsonb_build_object(
    'totalXp', (select coalesce(sum(xp), 0) from public.xp_awards
      where student_id = (select auth.uid())),
    'awards', coalesce((select jsonb_agg(p order by p.awarded_at desc, p.id desc) from (
      select * from page order by awarded_at desc, id desc limit 25
    ) p), '[]'::jsonb),
    'hasOlder', (select count(*) > 25 from page)
  );
$$;

revoke all on function public.student_xp_history(uuid) from public, anon, authenticated;
grant execute on function public.student_xp_history(uuid) to authenticated;

commit;
