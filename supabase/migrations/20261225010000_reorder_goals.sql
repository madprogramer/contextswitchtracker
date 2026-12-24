-- Manual goal ordering (#31).
--
-- Atomically applies a top-to-bottom ordering to all goals of one day.
-- Security invoker + owner filter: RLS applies, and ids that do not belong to
-- the caller or the given date make the whole transaction fail.

create or replace function public.reorder_goals(
  p_date date,
  p_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_requested integer;
  v_updated integer;
  v_total integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  v_requested := coalesce(cardinality(p_ids), 0);
  if v_requested = 0 then
    return;
  end if;

  if (
    select count(distinct x)
    from unnest(p_ids) as x
  ) <> v_requested then
    raise exception 'Duplicate goal ids in reorder request' using errcode = '22023';
  end if;

  select count(*)
    into v_total
    from public.goals
   where user_id = v_uid
     and date = p_date;

  if v_total <> v_requested then
    raise exception 'Reorder must include every goal for the date' using errcode = '22023';
  end if;

  update public.goals g
     set position = u.ord - 1
    from unnest(p_ids) with ordinality as u(id, ord)
   where g.id = u.id
     and g.user_id = v_uid
     and g.date = p_date;

  get diagnostics v_updated = row_count;
  if v_updated <> v_requested then
    raise exception 'Goals not found for this user and date' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.reorder_goals(date, uuid[]) from public;
grant execute on function public.reorder_goals(date, uuid[]) to authenticated;
