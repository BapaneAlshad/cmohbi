import type { SupabaseClient } from "@supabase/supabase-js";
import type { AttendanceEmployee } from "../gaji-gueh-import";

export type SavedAttendance = { id: string; period: string; employees: AttendanceEmployee[] };

const table = "workspace_attendance_reports";

function attendanceError(error: { code: string }) {
  if (error.code === "23505") return new Error("Absensi periode ini sudah tersimpan. Pilih periodenya untuk membuka rekap.");
  if (error.code === "42501") return new Error("Akun ini tidak memiliki izin untuk tindakan tersebut.");
  if (error.code === "PGRST205" || error.code === "42P01") return new Error("Penyimpanan absensi belum tersedia di database.");
  return new Error("Gagal mengakses data absensi. Coba lagi.");
}

export async function listAttendancePeriods(client: SupabaseClient, workspaceId: string): Promise<string[]> {
  const { data, error } = await client.from(table).select("period").eq("workspace_id", workspaceId).order("period", { ascending: false });
  if (error) throw attendanceError(error);
  return data.map((row) => row.period);
}

export async function loadAttendance(client: SupabaseClient, workspaceId: string, period: string): Promise<SavedAttendance | null> {
  const { data, error } = await client.from(table).select("id,period,employees").eq("workspace_id", workspaceId).eq("period", period).maybeSingle();
  if (error) throw attendanceError(error);
  return data;
}

export async function saveAttendance(client: SupabaseClient, workspaceId: string, period: string, employees: AttendanceEmployee[]): Promise<SavedAttendance> {
  const { data, error } = await client.from(table).insert({ workspace_id: workspaceId, period, employees }).select("id,period,employees").single();
  if (error) throw attendanceError(error);
  return data;
}

export async function deleteAttendance(client: SupabaseClient, workspaceId: string, id: string) {
  const { data, error } = await client.from(table).delete().eq("workspace_id", workspaceId).eq("id", id).select("id").maybeSingle();
  if (error) throw attendanceError(error);
  return Boolean(data);
}
