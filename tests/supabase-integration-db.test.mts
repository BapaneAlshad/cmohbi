import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("all Ngapaya migrations initialize an empty Supabase-compatible database without demo records", async (t) => {
  const db=new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create schema storage;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid);
      alter table storage.objects enable row level security;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
      grant usage on schema public,auth,storage to anon,authenticated,service_role;
      grant all on all tables in schema auth,storage to service_role;
    `);
    const directory=new URL('../supabase/migrations/',import.meta.url);
    const files=(await readdir(directory)).filter(f=>f.endsWith('.sql')).sort();
    for(const file of files){
      // PGlite has gen_random_uuid built in; production Supabase provides pgcrypto.
      const sql=(await readFile(new URL(file,directory),'utf8')).replace('create extension if not exists "pgcrypto";','');
      try {await db.exec(sql);}catch(error){throw new Error(`Migration ${file}: ${(error as Error).message}`);}
    }
    assert.equal((await db.query<{v:number}>('select public.campaign_schema_version() as v')).rows[0].v,1);
    for(const table of ['profiles','workspaces','campaigns','tasks','influencer_bookings']) assert.equal((await db.query<{n:number}>(`select count(*)::int as n from public.${table}`)).rows[0].n,0,table);
    const unprotected=await db.query<{tablename:string}>("select tablename from pg_tables where schemaname='public' and not rowsecurity");
    assert.deepEqual(unprotected.rows,[]);
    const id='00000000-0000-4000-8000-000000000001',workspace='00000000-0000-4000-8000-000000000002';
    await db.query("insert into auth.users(id,email) values($1,'owner@auth.ngapaya.local')",[id]);
    await db.query("insert into public.profiles(id,full_name,username,job_title) values($1,'Owner','owner','Super Admin')",[id]);
    await db.query("insert into public.workspaces(id,name,slug,owner_id) values($1,'Ngapaya','ngapaya',$2)",[workspace,id]);
    await db.query("insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,'owner')",[workspace,id]);
    await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${id}',false);`);
    assert.equal((await db.query('select id from public.profiles where id=$1',[id])).rows.length,1);
    assert.equal((await db.query('select workspace_id from public.workspace_members where user_id=$1',[id])).rows.length,1);
    await t.test("workspace members can read saved attendance and only Super Admin can import or delete it", async () => {
      const member = "00000000-0000-4000-8000-000000000003";
      const viewer = "00000000-0000-4000-8000-000000000004";
      const outsider = "00000000-0000-4000-8000-000000000005";
      const otherWorkspace = "00000000-0000-4000-8000-000000000006";
      await db.exec("reset role");
      for (const [user, username] of [[member, "member"], [viewer, "viewer"], [outsider, "outsider"]]) {
        await db.query("insert into auth.users(id,email) values($1,$2)", [user, username + "@auth.ngapaya.local"]);
        await db.query("insert into public.profiles(id,full_name,username) values($1,$2,$2)", [user, username]);
      }
      await db.query("insert into public.workspaces(id,name,slug,owner_id) values($1,'Other','other',$2)", [otherWorkspace, outsider]);
      await db.query("insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,'member'),($1,$3,'viewer'),($4,$5,'owner')",
        [workspace, member, viewer, otherWorkspace, outsider]);

      const login = async (user: string) => {
        await db.exec("reset role; set role authenticated");
        await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      };
      const employees = [{ id: "4:1", name: "Karyawan Uji", label: "Karyawan Uji", punches: { 2: { clockIn: "08:10", clockOut: "17:01" } } }];
      const insert = (targetWorkspace: string, period: string) => db.query(
        "insert into public.workspace_attendance_reports(workspace_id,period,employees) values($1,$2,$3::jsonb)",
        [targetWorkspace, period, JSON.stringify(employees)],
      );
      const read = () => db.query("select period,employees from public.workspace_attendance_reports");
      const remove = () => db.query("delete from public.workspace_attendance_reports where workspace_id=$1 returning period", [workspace]);

      await login(id);
      await insert(workspace, "2026-11");
      await assert.rejects(insert(workspace, "2026-11"), /duplicate key/);
      await assert.rejects(insert(otherWorkspace, "2026-11"), /row-level security/);
      for (const user of [member, viewer]) {
        await login(user);
        assert.deepEqual((await read()).rows, [{ period: "2026-11", employees }]);
        await assert.rejects(insert(workspace, "2026-12"), /row-level security/);
        assert.equal((await remove()).rows.length, 0);
        await assert.rejects(db.query("update public.workspace_attendance_reports set period='2026-12'"), /permission denied/);
      }
      await login(outsider);
      assert.equal((await read()).rows.length, 0);
      assert.equal((await remove()).rows.length, 0);
      await db.exec("reset role; set role anon");
      await assert.rejects(read(), /permission denied/);
      await login(id);
      assert.deepEqual((await remove()).rows, [{ period: "2026-11" }]);
      await login(viewer);
      assert.equal((await read()).rows.length, 0);
    });
    await t.test("saved payroll is private to its author, readable by Super Admin, and isolated across workspaces", async () => {
      const member = "00000000-0000-4000-8000-000000000003";
      const viewer = "00000000-0000-4000-8000-000000000004";
      const outsider = "00000000-0000-4000-8000-000000000005";
      const otherWorkspace = "00000000-0000-4000-8000-000000000006";
      const login = async (user: string) => {
        await db.exec("reset role; set role authenticated");
        await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      };
      const snapshot = { period: "2026-11", days: [{ day: 2, weekday: 1, status: "kerja", clockIn: "08:10", clockOut: "18:24", nextDay: false, overtimeNote: "Edit video" }], amounts: { salary: "3000000", bonus: "100000", kasbon: "50000" }, formulaVersion: "2026-12-round30-late2" };
      const insert = (owner: string, ws = workspace) => db.query<{id:string}>(
        "insert into public.payroll_recaps(workspace_id,user_id,period,employee_key,employee_name,snapshot) values($1,$2,'2026-11','employee-1','Uji',$3) returning id",
        [ws, owner, JSON.stringify(snapshot)]);
      await login(member);
      const recapId = (await insert(member)).rows[0].id;
      assert.deepEqual((await db.query<{snapshot:unknown}>("select snapshot from public.payroll_recaps where id=$1",[recapId])).rows[0].snapshot, snapshot);
      await assert.rejects(insert(viewer), /row-level security/);
      await assert.rejects(insert(member, otherWorkspace), /row-level security/);
      await assert.rejects(insert(member), /duplicate key/);
      assert.equal((await db.query("update public.payroll_recaps set employee_name='Updated' where id=$1 returning id",[recapId])).rows.length,1);
      await login(viewer);
      assert.equal((await db.query("select id from public.payroll_recaps")).rows.length,0);
      assert.equal((await db.query("update public.payroll_recaps set employee_name='Attack' where id=$1 returning id",[recapId])).rows.length,0);
      await insert(viewer);
      assert.equal((await db.query("select id from public.payroll_recaps")).rows.length,1);
      await login(id);
      assert.equal((await db.query("select id from public.payroll_recaps")).rows.length,2);
      assert.equal((await db.query("update public.payroll_recaps set employee_name='Admin edit' where id=$1 returning id",[recapId])).rows.length,0);
      await login(outsider);
      assert.equal((await db.query("select id from public.payroll_recaps")).rows.length,0);
      await db.exec("reset role");
      await db.query("insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,'member')",[otherWorkspace,member]);
      await login(member);
      await assert.rejects(db.query("update public.payroll_recaps set workspace_id=$1 where id=$2",[otherWorkspace,recapId]),/ownership cannot change/);
      await assert.rejects(db.query("update public.payroll_recaps set user_id=$1 where id=$2",[viewer,recapId]),/ownership cannot change/);
      await db.exec("reset role; set role anon");
      await assert.rejects(db.query("select * from public.payroll_recaps"),/permission denied/);
    });
    await db.exec('reset role;set role anon;');
    await assert.rejects(db.query('select * from public.profiles'));
  } finally {await db.close();}
});
