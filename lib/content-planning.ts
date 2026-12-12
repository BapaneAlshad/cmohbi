import type { AppData, EntityId, UserIdentity } from "./types.ts";

export const contentStatuses = ["Ide", "Produksi", "Editing", "Review", "Revisi", "Siap tayang", "Terbit"] as const;
export const contentPlatforms = ["Instagram", "TikTok", "YouTube", "Facebook", "Threads"] as const;
export const contentFormats = ["Reels", "Carousel", "Story", "Foto", "Video pendek"] as const;
export const contentGoals = ["Branding", "Traffic", "Sales", "Interaksi"] as const;
export const contentPillars = ["Keluarga RUMA", "Product & Outlet Activity", "Easy Order", "Trend / Viral", "Merch. Hot. Can"];
export type ContentStatus = typeof contentStatuses[number];
export type ContentPlatform = typeof contentPlatforms[number];
export type ContentDetails = {
  script: string; caption: string; referenceUrl: string; location: string; talent: string; props: string;
  product: string; outlet: string; audience: string; cta: string; promoTerms: string;
  finalUrl: string; publishedUrl: string; assetId: string; metric: string; lanFileId: string; fileName: string;
};
export type ContentPlanInput = {
  title: string; brandId: EntityId | null; campaignId: EntityId | null; picId: EntityId | null;
  taskId: EntityId | null; productionDate: string; publishDate: string; publishTime: string;
  platforms: ContentPlatform[]; format: typeof contentFormats[number]; pillar: string;
  goal: typeof contentGoals[number]; status: ContentStatus; details: ContentDetails;
};
export type ContentPlan = ContentPlanInput & { id: string; version: number; createdAt: string; updatedAt: string };
export function emptyContentPlan(): ContentPlanInput {
  return { title: "", brandId: null, campaignId: null, picId: null, taskId: null, productionDate: "", publishDate: "", publishTime: "", platforms: [], format: "Reels", pillar: "", goal: "Branding", status: "Ide",
    details: { script: "", caption: "", referenceUrl: "", location: "", talent: "", props: "", product: "", outlet: "", audience: "", cta: "", promoTerms: "", finalUrl: "", publishedUrl: "", assetId: "", metric: "", lanFileId: "", fileName: "" } };
}
export function canManageContent(identity?: Pick<UserIdentity, "accessRole">) {
  return !!identity?.accessRole && ["owner", "admin", "member"].includes(identity.accessRole);
}
export function validContentDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function safeContentUrl(value: string) {
  try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
}
export function validateContentPlan(input: ContentPlanInput, data: Pick<AppData, "brands" | "campaigns" | "users" | "tasks">) {
  if (!input.title.trim() || input.title.length > 200) throw new Error("Judul wajib diisi, maksimal 200 karakter.");
  if (!data.brands.some(b => String(b.id) === String(input.brandId))) throw new Error("Pilih brand yang tersedia.");
  if (input.campaignId != null) {
    const campaign = data.campaigns.find(c => String(c.id) === String(input.campaignId));
    if (!campaign || campaign.lifecycleStatus !== "active" || String(campaign.brandId) !== String(input.brandId)) throw new Error("Campaign harus aktif dan sesuai brand.");
  }
  if (input.picId != null && !data.users.some(u => u.status === "Aktif" && String(u.id) === String(input.picId))) throw new Error("PIC harus anggota aktif workspace.");
  if (input.taskId != null && !data.tasks.some(t => String(t.id) === String(input.taskId) && String(t.campaign) === String(input.campaignId) && t.contentCalendarType)) throw new Error("Tugas konten tidak sesuai campaign.");
  if (!contentStatuses.includes(input.status) || !contentFormats.includes(input.format) || !contentGoals.includes(input.goal)) throw new Error("Status, format, atau tujuan tidak valid.");
  if (!input.platforms.length || input.platforms.some(p => !contentPlatforms.includes(p)) || new Set(input.platforms).size !== input.platforms.length) throw new Error("Pilih minimal satu platform yang valid.");
  for (const date of [input.productionDate, input.publishDate]) if (date && !validContentDate(date)) throw new Error("Tanggal tidak valid.");
  if (input.publishTime && (!input.publishDate || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.publishTime))) throw new Error("Jam upload harus valid dan disertai tanggal upload.");
  if (["Siap tayang", "Terbit"].includes(input.status) && !input.publishDate) throw new Error("Isi jadwal upload sebelum siap tayang atau terbit.");
  if (input.pillar.length > 100 || Object.values(input.details).some(v => typeof v !== "string" || v.length > 20000)) throw new Error("Detail konten terlalu panjang.");
  for (const value of [input.details.referenceUrl, input.details.finalUrl, input.details.publishedUrl]) if (value && (!safeContentUrl(value) || value.length > 2000)) throw new Error("Link harus berupa alamat HTTP/HTTPS yang valid.");
  return { ...input, title: input.title.trim(), pillar: input.pillar.trim() };
}
export function contentPlanFromRow(row: Record<string, unknown>): ContentPlan {
  return { id: String(row.id), title: String(row.title), brandId: row.brand_id as string, campaignId: row.campaign_id as string | null, picId: row.pic_id as string | null, taskId: row.task_id as string | null,
    productionDate: String(row.production_date || ""), publishDate: String(row.publish_date || ""), publishTime: String(row.publish_time || "").slice(0, 5),
    platforms: row.platforms as ContentPlatform[], format: row.format as ContentPlan["format"], pillar: String(row.pillar || ""), goal: row.goal as ContentPlan["goal"], status: row.status as ContentStatus,
    details: { ...emptyContentPlan().details, ...row.details as ContentDetails }, version: Number(row.row_version), createdAt: String(row.created_at), updatedAt: String(row.updated_at) };
}
