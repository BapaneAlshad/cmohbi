create table public.payroll_recaps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  period text not null check (period ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'),
  employee_key text not null check (length(employee_key) between 1 and 200),
  employee_name text not null check (length(employee_name) between 1 and 300),
  snapshot jsonb not null check (
    jsonb_typeof(snapshot) = 'object'
    and snapshot ?& array['period','days','amounts','formulaVersion']
    and snapshot->>'period' = period
    and jsonb_typeof(snapshot->'days') = 'array'
    and jsonb_array_length(snapshot->'days') between 1 and 31
    and jsonb_typeof(snapshot->'amounts') = 'object'
    and snapshot->>'formulaVersion' = '2026-12-round30-late2'
  ),
  updated_at timestamptz not null default clock_timestamp(),
  unique (workspace_id, user_id, period, employee_key)
);
alter table public.payroll_recaps enable row level security;
revoke all on public.payroll_recaps from public, anon, authenticated;
grant select, insert, update on public.payroll_recaps to authenticated;

create policy "Owners and Super Admin read payroll recaps" on public.payroll_recaps
for select to authenticated using (
  public.is_workspace_member(workspace_id)
  and (user_id = (select auth.uid()) or public.is_workspace_manager(workspace_id))
);
create policy "Members create their own payroll recaps" on public.payroll_recaps
for insert to authenticated with check (
  public.is_workspace_member(workspace_id) and user_id = (select auth.uid())
);
create policy "Members update their own payroll recaps" on public.payroll_recaps
for update to authenticated
using (public.is_workspace_member(workspace_id) and user_id = (select auth.uid()))
with check (public.is_workspace_member(workspace_id) and user_id = (select auth.uid()));

create function public.guard_payroll_recap_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.workspace_id <> old.workspace_id or new.user_id <> old.user_id then
    raise exception 'Payroll ownership cannot change' using errcode = '42501';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.guard_payroll_recap_update() from public, anon, authenticated;
create trigger guard_payroll_recap_update before update on public.payroll_recaps
for each row execute function public.guard_payroll_recap_update();
