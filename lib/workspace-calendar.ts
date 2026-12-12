import type { Campaign, EntityId, InfluencerSchedule, Task } from "./types";
import { campaignCalendarEvents, contentPlanCalendarEvents, type CampaignCalendarEvent } from "./campaign-content-calendar.ts";
import type { ContentPlan } from "./content-planning.ts";

export type WorkspaceCalendarEvent = CampaignCalendarEvent & {
  kind: "official" | "influencer";
  campaignId: EntityId | null;
  campaignName: string;
  brand: string;
  archived: boolean;
  task?: Task;
  schedule?: InfluencerSchedule;
};

export function workspaceCalendarEvents(campaigns: Campaign[], tasks: Task[], schedules: InfluencerSchedule[], plans: ContentPlan[] = [], brands: { id: EntityId; name: string }[] = []): WorkspaceCalendarEvent[] {
  const allCampaigns = new Map(campaigns.map((campaign) => [String(campaign.id), campaign]));
  const byName = new Map<string, Campaign[]>();
  for (const campaign of allCampaigns.values()) {
    byName.set(campaign.name, [...(byName.get(campaign.name) ?? []), campaign]);
  }
  const linkedSchedules = schedules.flatMap((schedule) => {
    if (schedule.campaignId != null) return [schedule];
    const matches = byName.get(schedule.campaign) ?? [];
    return matches.length === 1 ? [{ ...schedule, campaignId: matches[0].id }] : [];
  });
  const taskById = new Map(tasks.map((task) => [`task:${task.id}`, task]));
  const scheduleById = new Map(linkedSchedules.map((schedule) => [`influencer:${schedule.id}`, schedule]));
  const seen = new Set<string>();
  const result: WorkspaceCalendarEvent[] = [];
  for (const campaign of allCampaigns.values()) {
    if (campaign.lifecycleStatus === "trashed") continue;
    for (const event of campaignCalendarEvents(campaign, tasks, linkedSchedules, plans)) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      const influencer = event.type === "influencer_upload";
      result.push({ ...event, kind: influencer ? "influencer" : "official", campaignId: campaign.id,
        campaignName: campaign.name, brand: campaign.brand, archived: campaign.lifecycleStatus === "archived",
        task: influencer ? undefined : taskById.get(event.id), schedule: influencer ? scheduleById.get(event.id) : undefined });
    }
  }
  for (const plan of plans.filter(p => p.campaignId == null)) {
    for (const event of contentPlanCalendarEvents(plan)) result.push({ ...event, kind: "official", campaignId: null, campaignName: "Tanpa campaign", brand: brands.find(b => String(b.id) === String(plan.brandId))?.name ?? "Brand", archived: false });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "id") || a.id.localeCompare(b.id));
}

export function filterWorkspaceCalendarEvents(events: WorkspaceCalendarEvent[], kind: "all" | "official" | "influencer", campaignId: string) {
  return events.filter((event) => (kind === "all" || event.kind === kind) && (campaignId === "all" || String(event.campaignId) === campaignId));
}
