import type { Campaign, ContentItem, InfluencerSchedule, Task } from "./types";
import { jakartaDateKey } from "./campaign-timeline.ts";
import { parseDateTime } from "./date-format.ts";
import { validContentDate, type ContentPlan } from "./content-planning.ts";

export type CampaignCalendarEvent = {
  id: string;
  date: string;
  type: "feed_carousel" | "reels" | "influencer_upload" | "official_content";
  contentPlan?: ContentPlan;
  title: string;
  subtitle: string;
  status: string;
};

function isCalendarDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function campaignCalendarEvents(campaign: Campaign, tasks: Task[], schedules: InfluencerSchedule[], plans: ContentPlan[] = []) {
  const taskEvents: CampaignCalendarEvent[] = tasks.flatMap((task) => {
    const type = task.contentCalendarType;
    const date = task.dueDate;
    if (plans.some(plan => plan.taskId != null && String(plan.taskId) === String(task.id))) return [];
    if (String(task.campaign ?? "") !== String(campaign.id) || (type !== "feed_carousel" && type !== "reels") || !isCalendarDate(date)) return [];
    return [{
      id: `task:${task.id}`,
      date,
      type,
      title: task.title,
      subtitle: `${type === "feed_carousel" ? "Official · Feed / Carousel" : "Official · Reels"} · Deadline produksi (lama)`,
      status: task.status,
    }];
  });

  const influencerEvents: CampaignCalendarEvent[] = schedules.flatMap((schedule) => {
    const linked = schedule.campaignId != null
      ? String(schedule.campaignId) === String(campaign.id)
      : schedule.campaign === campaign.name;
    if (!linked || !isCalendarDate(schedule.uploadDate)) return [];
    return [{
      id: `influencer:${schedule.id}`,
      date: schedule.uploadDate,
      type: "influencer_upload",
      title: schedule.themeName || schedule.content || schedule.influencer,
      subtitle: `Influencer · ${schedule.influencer}`,
      status: schedule.status,
    }];
  });

  const editorial = plans.filter(plan => String(plan.campaignId ?? "") === String(campaign.id)).flatMap(contentPlanCalendarEvents);
  return [...taskEvents, ...influencerEvents, ...editorial].sort((left, right) => left.date.localeCompare(right.date) || left.title.localeCompare(right.title, "id"));
}

export function contentPlanCalendarEvents(plan: ContentPlan): CampaignCalendarEvent[] {
  if (!validContentDate(plan.publishDate)) return [];
  return [{ id: `content:${plan.id}`, date: plan.publishDate, type: "official_content", title: plan.title,
    subtitle: `Official · ${plan.format}${plan.publishTime ? ` · ${plan.publishTime} WIB` : ""}`, status: plan.status, contentPlan: plan }];
}

export function calendarMonthCells(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const firstCell = new Date(year, monthIndex, 1 - mondayOffset);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(firstCell.getFullYear(), firstCell.getMonth(), firstCell.getDate() + index);
    const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return { dateKey, day: date.getDate(), inMonth: date.getMonth() === monthIndex && date.getFullYear() === year };
  });
}

export function calendarMonthTitle(year: number, monthIndex: number) {
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(new Date(year, monthIndex, 1));
}

export function workspaceContentByDate(content: ContentItem[]) {
  const byDate = new Map<string, ContentItem[]>();
  for (const item of content) {
    // Entries with only a day number were originally displayed in October 2026.
    const scheduled = item.scheduledAt?.trim() || `2026-10-${String(item.date).padStart(2, "0")}`;
    const instant = parseDateTime(scheduled);
    const date = instant ? jakartaDateKey(instant) : scheduled;
    if (!isCalendarDate(date)) continue;
    const entries = byDate.get(date);
    if (entries) entries.push(item);
    else byDate.set(date, [item]);
  }
  return byDate;
}
