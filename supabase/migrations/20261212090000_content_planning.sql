-- Editorial records are independent from task deadlines and social publishing jobs.
create table public.content_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  brand_id uuid not null references public.brands(id),
  campaign_id uuid references public.campaigns(id) on delete cascade,
  pic_id uuid references public.profiles(id),
  task_id uuid references public.tasks(id) on delete set null,
  title text not null check (length(btrim(title)) between 1 and 200),
  production_date date,
  publish_date date,
  publish_time time,
  platforms text[] not null check (cardinality(platforms) between 1 and 5 and platforms <@ array['Instagram','TikTok','YouTube','Facebook','Threads']::text[]),
  format text not null check (format in ('Reels','Carousel','Story','Foto','Video pendek')),
  pillar text not null default '' check (length(pillar) <= 100),
  goal text not null check (goal in ('Branding','Traffic','Sales','Interaksi')),
  status text not null check (status in ('Ide','Produksi','Editing','Review','Revisi','Siap tayang','Terbit')),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  row_version integer not null default 1,
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (publish_time is null or publish_date is not null),
  check (status not in ('Siap tayang','Terbit') or publish_date is not null)
);
create index content_plans_workspace_publish on public.content_plans(workspace_id,publish_date);
create index content_plans_campaign on public.content_plans(campaign_id);
create index content_plans_brand on public.content_plans(brand_id);
create index content_plans_pic on public.content_plans(pic_id);
create unique index content_plans_task on public.content_plans(task_id) where task_id is not null;
alter table public.content_plans enable row level security;
revoke all on public.content_plans from public,anon,authenticated;
grant select on public.content_plans to authenticated;
create policy "Workspace members read editorial content" on public.content_plans for select to authenticated
using (public.is_workspace_member(workspace_id));

create function public.save_content_plan(p_workspace uuid,p_id uuid,p_version integer,p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.content_plans; previous public.content_plans; item record; campaign_brand uuid;
begin
  perform 1 from public.workspace_members where workspace_id=p_workspace and user_id=auth.uid() and role in ('owner','admin','member') for share;
  if not found then raise exception 'Tidak memiliki izin mengelola konten workspace.'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' then raise exception 'Data konten tidak valid.'; end if;
  if p_id is not null then
    select * into previous from public.content_plans where id=p_id and workspace_id=p_workspace for update;
    if not found then raise exception 'Konten tidak tersedia.'; end if;
    if p_version is distinct from previous.row_version then raise exception 'STALE_CONTENT'; end if;
    if previous.campaign_id is not null and not exists(select 1 from public.campaigns where id=previous.campaign_id and lifecycle_status='active') then raise exception 'Campaign arsip atau sampah hanya dapat dibaca.'; end if;
  end if;
  r := jsonb_populate_record(null::public.content_plans,jsonb_build_object(
    'brand_id',p_input->'brandId','campaign_id',p_input->'campaignId','pic_id',p_input->'picId','task_id',p_input->'taskId',
    'title',btrim(p_input->>'title'),'production_date',nullif(p_input->>'productionDate',''),
    'publish_date',nullif(p_input->>'publishDate',''),'publish_time',nullif(p_input->>'publishTime',''),
    'platforms',p_input->'platforms','format',p_input->'format','pillar',coalesce(p_input->>'pillar',''),
    'goal',p_input->'goal','status',p_input->'status','details',coalesce(p_input->'details','{}'::jsonb)));
  if not exists(select 1 from public.brands where id=r.brand_id and workspace_id=p_workspace) then raise exception 'Brand tidak tersedia di workspace.'; end if;
  if r.campaign_id is not null then
    select brand_id into campaign_brand from public.campaigns where id=r.campaign_id and workspace_id=p_workspace and lifecycle_status='active' for share;
    if not found or campaign_brand is distinct from r.brand_id then raise exception 'Campaign harus aktif dan sesuai brand.'; end if;
  end if;
  if r.pic_id is not null and not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=r.pic_id) then raise exception 'PIC tidak tersedia di workspace.'; end if;
  if r.task_id is not null and not exists(select 1 from public.tasks where id=r.task_id and workspace_id=p_workspace and campaign_id=r.campaign_id and content_calendar_type is not null
    and (status::text <> 'backlog' or exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=auth.uid() and role in ('owner','admin')))) then raise exception 'Tugas konten tidak sesuai campaign atau izin akses.'; end if;
  if r.publish_time is not null and (r.publish_time >= '24:00'::time or extract(second from r.publish_time) <> 0) then raise exception 'Jam upload tidak valid.'; end if;
  if cardinality(r.platforms) <> (select count(distinct x) from unnest(r.platforms) x) then raise exception 'Platform tidak boleh duplikat.'; end if;
  if jsonb_typeof(r.details) is distinct from 'object' then raise exception 'Detail harus berupa objek.'; end if;
  for item in select key,value from jsonb_each(r.details) loop
    if item.key <> all(array['script','caption','referenceUrl','location','talent','props','product','outlet','audience','cta','promoTerms','finalUrl','publishedUrl','assetId','metric','lanFileId','fileName'])
      or jsonb_typeof(item.value) <> 'string' or length(item.value #>> '{}') > 20000 then raise exception 'Detail konten tidak valid.'; end if;
    if item.key in ('referenceUrl','finalUrl','publishedUrl') and (item.value #>> '{}') <> ''
      and ((item.value #>> '{}') !~* '^https?://[^\s/@]+[^\s]*$' or length(item.value #>> '{}') > 2000) then raise exception 'Link harus HTTP/HTTPS yang valid.'; end if;
  end loop;
  if coalesce(r.details->>'assetId','') <> '' and not exists(select 1 from public.media_assets where id=(r.details->>'assetId')::uuid and workspace_id=p_workspace) then raise exception 'File tidak tersedia di workspace.'; end if;
  if p_id is null then
    insert into public.content_plans(workspace_id,brand_id,campaign_id,pic_id,task_id,title,production_date,publish_date,publish_time,platforms,format,pillar,goal,status,details,created_by,updated_by)
    values(p_workspace,r.brand_id,r.campaign_id,r.pic_id,r.task_id,r.title,r.production_date,r.publish_date,r.publish_time,r.platforms,r.format,r.pillar,r.goal,r.status,r.details,auth.uid(),auth.uid()) returning * into r;
  else
    update public.content_plans set brand_id=r.brand_id,campaign_id=r.campaign_id,pic_id=r.pic_id,task_id=r.task_id,title=r.title,
      production_date=r.production_date,publish_date=r.publish_date,publish_time=r.publish_time,platforms=r.platforms,
      format=r.format,pillar=r.pillar,goal=r.goal,status=r.status,details=r.details,row_version=previous.row_version+1,updated_at=now(),updated_by=auth.uid()
    where id=p_id returning * into r;
  end if;
  return to_jsonb(r);
end $$;
create function public.delete_content_plan(p_workspace uuid,p_id uuid,p_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.content_plans;
begin
  perform 1 from public.workspace_members where workspace_id=p_workspace and user_id=auth.uid() and role in ('owner','admin','member') for share;
  if not found then raise exception 'Tidak memiliki izin menghapus konten.'; end if;
  select * into r from public.content_plans where id=p_id and workspace_id=p_workspace for update;
  if not found then raise exception 'Konten tidak tersedia.'; end if;
  if p_version is distinct from r.row_version then raise exception 'STALE_CONTENT'; end if;
  if r.campaign_id is not null and not exists(select 1 from public.campaigns where id=r.campaign_id and lifecycle_status='active') then raise exception 'Campaign arsip atau sampah hanya dapat dibaca.'; end if;
  delete from public.content_plans where id=p_id;
end $$;
revoke all on function public.save_content_plan(uuid,uuid,integer,jsonb) from public,anon;
revoke all on function public.delete_content_plan(uuid,uuid,integer) from public,anon;
grant execute on function public.save_content_plan(uuid,uuid,integer,jsonb) to authenticated;
grant execute on function public.delete_content_plan(uuid,uuid,integer) to authenticated;
