import type { SupabaseClient } from "@supabase/supabase-js";
import { contentPlanFromRow, type ContentPlanInput } from "../content-planning";

export async function saveContentPlan(client: SupabaseClient, workspaceId: string, input: ContentPlanInput, id?: string, version?: number) {
  const { data, error } = await client.rpc("save_content_plan", { p_workspace: workspaceId, p_id: id ?? null, p_version: version ?? null, p_input: input });
  if (error) throw new Error(error.message.includes("STALE_CONTENT") ? "Konten sudah diubah anggota lain. Tutup form, segarkan data, lalu buka kembali." : error.message);
  return contentPlanFromRow(data as Record<string, unknown>);
}
export async function deleteContentPlan(client: SupabaseClient, workspaceId: string, id: string, version: number) {
  const { error } = await client.rpc("delete_content_plan", { p_workspace: workspaceId, p_id: id, p_version: version });
  if (error) throw new Error(error.message.includes("STALE_CONTENT") ? "Konten sudah berubah. Segarkan sebelum menghapus." : error.message);
}
