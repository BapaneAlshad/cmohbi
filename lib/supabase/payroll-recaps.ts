import type { SupabaseClient } from "@supabase/supabase-js";
import type { AttendanceDay } from "../gaji-gueh";
import { attendanceStatusLabels, createAttendanceDays, isAttendancePeriod, isPayrollAmount } from "../gaji-gueh.ts";

export type PayrollSnapshot = {
  period: string;
  employee: { id: string; name: string } | null;
  excelActiveDays: number | null;
  days: AttendanceDay[];
  amounts: { salary: string; bonus: string; kasbon: string };
  formulaVersion: "2026-12-round30-late2";
};
export type PayrollRecapEntry = {
  id: string; user_id: string; period: string; employee_name: string;
  updated_at: string;
  owner: { full_name: string } | null;
};
export type SavedPayrollRecap = PayrollRecapEntry & { snapshot: PayrollSnapshot };
const table = "payroll_recaps";
const columns = "id,user_id,period,employee_name,updated_at,owner:profiles!payroll_recaps_user_id_fkey(full_name)";
export function isPayrollSnapshot(value: unknown): value is PayrollSnapshot {
  if (!value || typeof value !== "object") return false;
  const data = value as PayrollSnapshot;
  if (typeof data.period !== "string" || !isAttendancePeriod(data.period) || data.formulaVersion !== "2026-12-round30-late2") return false;
  if (data.employee !== null && (!data.employee || typeof data.employee.id !== "string" || typeof data.employee.name !== "string")) return false;
  if (data.excelActiveDays !== null && (!Number.isInteger(data.excelActiveDays) || data.excelActiveDays < 0 || data.excelActiveDays > 31)) return false;
  if (!data.amounts || ![data.amounts.salary, data.amounts.bonus, data.amounts.kasbon].every((amount) => typeof amount === "string" && isPayrollAmount(Number(amount)))) return false;
  const calendar = createAttendanceDays(data.period);
  const clock = (time: unknown) => typeof time === "string" && (time === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(time));
  return Array.isArray(data.days) && data.days.length === calendar.length && data.days.every((day, index) =>
    day && day.day === calendar[index].day && day.weekday === calendar[index].weekday && Object.hasOwn(attendanceStatusLabels, day.status)
    && clock(day.clockIn) && clock(day.clockOut) && typeof day.nextDay === "boolean"
    && (day.overtimeNote === undefined || (typeof day.overtimeNote === "string" && day.overtimeNote.length <= 1000)));
}
function fail(error: { code?: string }) {
  if (error.code === "42P01" || error.code === "PGRST205") return new Error("Penyimpanan rekap gaji belum tersedia. Migrasi database perlu diterapkan.");
  if (error.code === "23505") return new Error("Rekap nama dan periode ini sudah tersimpan. Buka rekap tersebut untuk memperbaruinya.");
  return new Error("Gagal mengakses rekap gaji. Periksa koneksi dan izin akun, lalu coba lagi.");
}
export async function listPayrollRecaps(client: SupabaseClient, workspace: string): Promise<PayrollRecapEntry[]> {
  const { data, error } = await client.from(table).select(columns).eq("workspace_id", workspace).order("period", { ascending: false }).order("updated_at", { ascending: false });
  if (error) throw fail(error);
  return data as unknown as PayrollRecapEntry[];
}
export async function loadPayrollRecap(client: SupabaseClient, workspace: string, id: string): Promise<SavedPayrollRecap> {
  const { data, error } = await client.from(table).select(`${columns},snapshot`).eq("workspace_id", workspace).eq("id", id).single();
  if (error) throw fail(error);
  if (!isPayrollSnapshot(data.snapshot)) throw new Error("Format rekap tersimpan tidak valid atau menggunakan aturan hitung yang berbeda.");
  return data as unknown as SavedPayrollRecap;
}
export async function persistPayrollRecap(client: SupabaseClient, workspace: string, snapshot: PayrollSnapshot, previous: SavedPayrollRecap | null) {
  if (!isPayrollSnapshot(snapshot)) throw new Error("Lengkapi periode dan nominal rekap sebelum menyimpan.");
  const values = { period: snapshot.period, employee_key: snapshot.employee?.id ?? "manual", employee_name: snapshot.employee?.name ?? "Rekap pribadi", snapshot };
  const query = previous
    ? client.from(table).update(values).eq("workspace_id", workspace).eq("id", previous.id).eq("updated_at", previous.updated_at)
    : client.from(table).insert({ ...values, workspace_id: workspace });
  const { data, error } = await query.select(`${columns},snapshot`).maybeSingle();
  if (error) throw fail(error);
  if (!data) throw new Error("Rekap sudah berubah atau tidak bisa diedit. Buka kembali rekap sebelum menyimpan.");
  return data as unknown as SavedPayrollRecap;
}
