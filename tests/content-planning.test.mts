import test from "node:test";
import assert from "node:assert/strict";
import { canManageContent, emptyContentPlan, safeContentUrl, validateContentPlan, type ContentPlan } from "../lib/content-planning.ts";
import { workspaceCalendarEvents } from "../lib/workspace-calendar.ts";
import type { AppData, Campaign, Task } from "../lib/types.ts";

const campaign = { id: "campaign", brandId: "brand", brand: "RUMA", name: "Ngopag", lifecycleStatus: "active" } as Campaign;
const task = { id: "task", campaign: "campaign", contentCalendarType: "reels", title: "Deadline", dueDate: "2026-12-04", status: "To Do" } as Task;
const data = { brands: [{ id: "brand", name: "RUMA" }], campaigns: [campaign], users: [{ id: "pic", status: "Aktif" }], tasks: [task] } as AppData;
const draft = () => ({ ...emptyContentPlan(), title: "Ngopag", brandId: "brand", platforms: ["Instagram" as const] });

test("editorial validates real dates and URLs, allows an unscheduled idea, and ties campaign to brand", () => {
  assert.equal(validateContentPlan(draft(), data).publishDate, "");
  assert.throws(() => validateContentPlan({ ...draft(), publishDate: "2026-02-30" }, data), /Tanggal/);
  assert.throws(() => validateContentPlan({ ...draft(), publishTime: "18:00" }, data), /Jam/);
  assert.throws(() => validateContentPlan({ ...draft(), status: "Siap tayang" }, data), /jadwal/);
  assert.throws(() => validateContentPlan({ ...draft(), campaignId: "other" }, data), /Campaign/);
  assert.throws(() => validateContentPlan({ ...draft(), picId: "other" }, data), /PIC/);
  assert.throws(() => validateContentPlan({ ...draft(), platforms: [] }, data), /platform/);
  assert.throws(() => validateContentPlan({ ...draft(), details: { ...draft().details, finalUrl: "javascript:alert(1)" } }, data), /Link/);
  assert.equal(safeContentUrl("https://user:pass@example.org"), null);
  assert.equal(canManageContent({ accessRole: "viewer" }), false);
  assert.equal(canManageContent({ accessRole: "member" }), true);
});

test("editorial calendar uses publish date independently from production and task deadline and avoids duplicate task", () => {
  const plan: ContentPlan = { ...draft(), id: "plan", version: 1, createdAt: "", updatedAt: "", taskId: "task", campaignId: "campaign", productionDate: "2026-12-04", publishDate: "2026-12-13", publishTime: "18:30" };
  const events = workspaceCalendarEvents([campaign], [task], [], [plan], data.brands);
  assert.equal(events.length, 1);
  assert.equal(events[0].date, "2026-12-13");
  assert.match(events[0].subtitle, /18:30 WIB/);
  assert.equal(workspaceCalendarEvents([campaign], [task], [], [{ ...plan, publishDate: "", publishTime: "" }]).length, 0);
  const standalone = workspaceCalendarEvents([], [], [], [{ ...plan, campaignId: null, taskId: null }], data.brands);
  assert.equal(standalone[0].campaignId, null);
  assert.equal(standalone[0].brand, "RUMA");
  assert.equal(workspaceCalendarEvents([{ ...campaign, lifecycleStatus: "trashed" }], [task], [], [plan]).length, 0);
});
