create table public.workspace_attendance_reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  period text not null check (period ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'),
  employees jsonb not null check (jsonb_typeof(employees) = 'array' and employees <> '[]'::jsonb),
  unique (workspace_id, period)
);

alter table public.workspace_attendance_reports enable row level security;
revoke all on public.workspace_attendance_reports from public, anon, authenticated;
grant select, insert, delete on public.workspace_attendance_reports to authenticated;

create policy "Workspace members read attendance reports"
on public.workspace_attendance_reports for select to authenticated
using (public.is_workspace_member(workspace_id));

create policy "Super Admin imports attendance reports"
on public.workspace_attendance_reports for insert to authenticated
with check (public.is_workspace_manager(workspace_id));

create policy "Super Admin deletes attendance reports"
on public.workspace_attendance_reports for delete to authenticated
using (public.is_workspace_manager(workspace_id));
