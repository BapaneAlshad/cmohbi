import { calendarDay } from "./campaign-timeline.ts";
import { isAttendancePeriod, type AttendancePunches } from "./gaji-gueh.ts";

export type AttendanceEmployee = {
  id: string;
  name: string;
  label: string;
  punches: Partial<Record<number, AttendancePunches>>;
};

export type AttendanceWorkbook = {
  sheetName: string;
  period: string;
  employees: AttendanceEmployee[];
};

const cellText = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();

function dayColumns(rows: unknown[][]) {
  let best = new Map<number, number>();
  for (const row of rows.slice(0, 20)) {
    const columns = new Map<number, number>();
    row.forEach((cell, column) => {
      const text = cellText(cell);
      if (/^(0?[1-9]|[12]\d|3[01])$/.test(text) && !columns.has(Number(text))) {
        columns.set(Number(text), column);
      }
    });
    if (columns.size > best.size) best = columns;
  }
  return best;
}

function attendancePeriod(rows: unknown[][]) {
  for (const row of rows.slice(0, 8)) {
    for (const cell of row) {
      const range = cellText(cell).match(/\b(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})\b/);
      if (!range) continue;
      const [, start, end] = range;
      const month = start.slice(0, 7);
      if (isAttendancePeriod(month) && start <= end && calendarDay(start) !== null && calendarDay(end) !== null) return month;
    }
  }
  return "";
}

function readPunches(cell: unknown): AttendancePunches {
  // Fingerprint reports can put consecutive punches in one cell without separators.
  const text = cellText(cell).replace(/(\d{1,2}:\d{2}(?::\d{2})?)(?=\d{1,2}:)/g, "$1 ");
  const times: string[] = [];
  for (const match of text.matchAll(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(am\b|pm\b)?(?!\d)/gi)) {
    const [, hour, minute, meridiem] = match;
    let hours = Number(hour);
    if (Number(minute) > 59 || hours > 23) continue;
    if (meridiem) {
      if (hours < 1 || hours > 12) continue;
      hours = (hours % 12) + (meridiem.toLowerCase() === "pm" ? 12 : 0);
    }
    times.push(`${String(hours).padStart(2, "0")}:${minute}`);
  }

  const first = times[0];
  if (!first) return { clockIn: "", clockOut: "" };
  if (times.length > 1) return { clockIn: first, clockOut: times[times.length - 1] };
  return first < "12:00" ? { clockIn: first, clockOut: "" } : { clockIn: "", clockOut: first };
}

function readEmployees(rows: unknown[][], columns: Map<number, number>, firstCell: { r: number; c: number }) {
  const employees: Omit<AttendanceEmployee, "label">[] = [];
  const nameCounts = new Map<string, number>();
  rows.slice(0, -1).forEach((row, index) => {
    row.forEach((cell, column) => {
      if (!/^nama\s*:\s*$/i.test(cellText(cell))) return;
      const name = row.slice(column + 1, column + 8).map(cellText).find(Boolean);
      if (!name) return;

      const punches: AttendanceEmployee["punches"] = {};
      for (const [day, punchColumn] of columns) {
        const entry = readPunches(rows[index + 1][punchColumn]);
        if (entry.clockIn || entry.clockOut) punches[day] = entry;
      }
      employees.push({ id: `${firstCell.r + index + 1}:${firstCell.c + column + 1}`, name, punches });
      const normalizedName = name.toLocaleLowerCase("id-ID");
      nameCounts.set(normalizedName, (nameCounts.get(normalizedName) ?? 0) + 1);
    });
  });
  return employees.map((employee) => {
    const [row, column] = employee.id.split(":");
    const duplicate = (nameCounts.get(employee.name.toLocaleLowerCase("id-ID")) ?? 0) > 1;
    return { ...employee, label: duplicate ? `${employee.name} (baris ${row}, kolom ${column})` : employee.name };
  });
}

export async function readAttendanceFile(file: Pick<File, "name" | "arrayBuffer">): Promise<AttendanceWorkbook> {
  if (!/\.(xls|xlsx|xlsm|csv)$/i.test(file.name)) {
    throw new Error("Pilih file absensi berformat XLS, XLSX, XLSM, atau CSV.");
  }

  let sheetName: string;
  let rows: unknown[][];
  let firstCell: { r: number; c: number };
  try {
    const [xlsx, buffer] = await Promise.all([import("xlsx"), file.arrayBuffer()]);
    if (/\.xls$/i.test(file.name)) {
      xlsx.set_cptable(await import("xlsx/dist/cpexcel.full.mjs"));
    }
    const workbook = xlsx.read(buffer, { raw: true, cellFormula: false, cellHTML: false });
    sheetName = workbook.SheetNames.find((name) => name.toLowerCase().includes("lap. log absen")) ?? workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    firstCell = xlsx.utils.decode_range(sheet["!ref"] ?? "A1").s;
    rows = xlsx.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, blankrows: true });
  } catch {
    throw new Error("File absensi tidak dapat dibaca. Periksa file atau simpan ulang tanpa kata sandi.");
  }

  const columns = dayColumns(rows);
  if (columns.size < 10) {
    throw new Error("Baris tanggal 1–31 tidak ditemukan. Gunakan format laporan Lap. Log Absen.");
  }

  const employees = readEmployees(rows, columns, firstCell);
  if (!employees.length) throw new Error("Nama karyawan tidak ditemukan. Periksa blok Nama: pada laporan absensi.");
  return { sheetName, period: attendancePeriod(rows), employees };
}
