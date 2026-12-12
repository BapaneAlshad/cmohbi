import test from "node:test";
import assert from "node:assert/strict";
import type { Campaign, ContentItem, InfluencerSchedule, Task } from "../lib/types.ts";
import { campaignCalendarEvents, calendarMonthCells, calendarMonthTitle, workspaceContentByDate } from "../lib/campaign-content-calendar.ts";
import { workspaceCalendarEvents, filterWorkspaceCalendarEvents } from "../lib/workspace-calendar.ts";

const campaign: Campaign = {
  id: "campaign-a", name: "Campaign A", brand: "HBI", objective: "", period: "", status: "Berjalan", progress: 0,
  budget: 0, spent: 0, kpi: "", tasks: 0, content: 0, lifecycleStatus: "active",
};

function makeTask(overrides: Partial<Task> = {}): Task {
  return { id: "task-1", title: "Task konten", brand: "HBI", pic: "Belum ditentukan", due: "2026-10-15", dueDate: "2026-10-15", contentCalendarType: "feed_carousel", priority: "Sedang", status: "To Do", campaign: campaign.id, ...overrides };
}

function makeSchedule(overrides: Partial<InfluencerSchedule> = {}): InfluencerSchedule {
  return { id: "booking-1", influencer: "Nadia", platform: "Instagram", campaign: campaign.name, campaignId: campaign.id, content: "Konten influencer", visitDate: "2026-10-12", uploadDate: "2026-10-15", date: "2026-10-12", time: "10:00", status: "Terjadwal", rate: 0, spent: 0, paymentStatus: "Belum dibayar", ...overrides };
}

test("kalender hanya mengambil deadline konten dari campaign yang dipilih", () => {
  const events = campaignCalendarEvents(campaign, [
    makeTask(),
    makeTask({ id: "task-2", title: "Reels", contentCalendarType: "reels", status: "Done" }),
    makeTask({ id: "task-old", contentCalendarType: undefined }),
    makeTask({ id: "task-no-date", dueDate: undefined }),
    makeTask({ id: "task-other-campaign", campaign: "campaign-b" }),
  ], []);
  assert.equal(events.length, 2);
  assert.deepEqual(events.map((event) => event.type).sort(), ["feed_carousel", "reels"]);
  assert.ok(events.some((event) => event.status === "Done"));
});

test("jadwal influencer memakai tanggal upload, bukan visit atau tanggal legacy", () => {
  const events = campaignCalendarEvents(campaign, [], [
    makeSchedule(),
    makeSchedule({ id: "visit-only", uploadDate: null, date: "2026-10-15" }),
    makeSchedule({ id: "legacy-no-upload", campaignId: undefined, uploadDate: undefined, visitDate: "2026-10-15", date: "2026-10-15" }),
    makeSchedule({ id: "unlinked", campaign: "Tanpa campaign", campaignId: null }),
  ]);
  assert.equal(events.length, 1);
  assert.equal(events[0].date, "2026-10-15");
  assert.equal(events[0].type, "influencer_upload");
});

test("beberapa event pada tanggal sama dipertahankan dan tanggal tidak di-offset zona waktu", () => {
  const events = campaignCalendarEvents(campaign, [makeTask()], [makeSchedule()]);
  assert.equal(events.length, 2);
  assert.deepEqual(events.map((event) => event.date), ["2026-10-15", "2026-10-15"]);
});

test("tanggal kalender yang tidak valid diabaikan", () => {
  const events = campaignCalendarEvents(campaign, [makeTask({ dueDate: "2026-02-30" })], [makeSchedule({ uploadDate: "2026-13-01" })]);
  assert.deepEqual(events, []);
});

test("month grid dimulai Senin, mencakup 42 hari, dan menangani pergantian tahun", () => {
  const cells = calendarMonthCells(2027, 0);
  assert.equal(cells.length, 42);
  assert.equal(cells[0].dateKey, "2026-12-28");
  assert.equal(cells[0].inMonth, false);
  assert.equal(cells.find((cell) => cell.dateKey === "2027-01-01")?.inMonth, true);
  assert.match(calendarMonthTitle(2027, 0), /Januari 2027/i);
});

test("konten workspace dikelompokkan menurut tanggal WIB, termasuk jadwal pada pergantian bulan", () => {
  const content: ContentItem = { id: 1, title: "Konten", date: 1, status: "Draf", brand: "HBI", platform: "Instagram" };
  const grouped = workspaceContentByDate([
    { ...content, scheduledAt: "2026-12-01" },
    { ...content, id: 2, scheduledAt: "2026-11-30T17:00:00Z" },
    { ...content, id: 3, scheduledAt: "2026-11-30T16:59:59Z" },
    { ...content, id: 4, scheduledAt: "2026-12-01T23:59" },
    { ...content, id: 5, scheduledAt: "2027-02-29" },
    { ...content, id: 6, date: 12 },
  ]);
  assert.deepEqual(grouped.get("2026-12-01")?.map(({ id }) => id), [1, 2, 4]);
  assert.deepEqual(grouped.get("2026-11-30")?.map(({ id }) => id), [3]);
  assert.deepEqual(grouped.get("2026-10-12")?.map(({ id }) => id), [6]);
  assert.equal(grouped.has("2027-02-29"), false);
});

test("workspace calendar combines active and archived campaign schedules without including trash or duplicate entries", () => {
  const archive: Campaign = { ...campaign, id: "archive", name: "Arsip", lifecycleStatus: "archived" };
  const trash: Campaign = { ...campaign, id: "trash", name: "Sampah", lifecycleStatus: "trashed" };
  const events = workspaceCalendarEvents([campaign, archive, trash, campaign], [
    makeTask(), makeTask(), makeTask({ id: "archived-task", campaign: archive.id, status: "Done" }),
    makeTask({ id: "trashed-task", campaign: trash.id }), makeTask({ id: "not-content", contentCalendarType: null }),
  ], [makeSchedule(), makeSchedule({ id: "archived-booking", campaignId: archive.id, campaign: archive.name, status: "Dibatalkan" })]);
  assert.equal(events.length, 4);
  assert.equal(events.filter((event) => event.archived).length, 2);
  assert.ok(events.some((event) => event.task?.status === "Done"));
  assert.ok(events.some((event) => event.schedule?.status === "Dibatalkan"));
  assert.deepEqual(events.map((event) => event.date), Array(4).fill("2026-10-15"));
});

test("workspace calendar resolves legacy names only when unique and does not override explicit foreign campaign IDs", () => {
  const schedules = [makeSchedule({ campaignId: null }), makeSchedule({ id: "missing-id", campaignId: "missing" }), makeSchedule({ id: "no-upload", uploadDate: null })];
  assert.equal(workspaceCalendarEvents([campaign], [], schedules).length, 1);
  assert.deepEqual(workspaceCalendarEvents([campaign, { ...campaign, id: "duplicate-name" }], [], schedules), []);
  assert.deepEqual(workspaceCalendarEvents([campaign], [], [makeSchedule({ uploadDate: "2026-02-30" })]), []);
});

test("workspace source and campaign filters intersect without mutating all schedules", () => {
  const other: Campaign = { ...campaign, id: "other", name: "Other" };
  const events = workspaceCalendarEvents([campaign, other], [makeTask(), makeTask({ id: "other-task", campaign: other.id })], [makeSchedule()]);
  assert.equal(filterWorkspaceCalendarEvents(events, "all", "all").length, 3);
  assert.equal(filterWorkspaceCalendarEvents(events, "official", "all").length, 2);
  assert.equal(filterWorkspaceCalendarEvents(events, "influencer", "campaign-a").length, 1);
  assert.equal(filterWorkspaceCalendarEvents(events, "influencer", "other").length, 0);
  assert.equal(events.length, 3);
});
