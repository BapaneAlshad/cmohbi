import assert from "node:assert/strict";
import test from "node:test";
import { utils, write } from "xlsx";
import { calculatePayroll, createAttendanceDays } from "../lib/gaji-gueh.ts";
import { isPayrollSnapshot } from "../lib/supabase/payroll-recaps.ts";
import { readAttendanceFile } from "../lib/gaji-gueh-import.ts";

const formatCases = [
  { extension: "xlsx", bookType: "xlsx" },
  { extension: "xls", bookType: "biff8" },
  { extension: "xlsm", bookType: "xlsm" },
  { extension: "csv", bookType: "csv" },
] as const;

function attendanceRows(period = "2024-02-01 ~ 2024-02-29") {
  return [
    ["Periode", period],
    [],
    ["Tanggal", ...Array.from({ length: 31 }, (_, index) => index + 1)],
    [" NAMA : ", "", "Karyawan Uji"],
    ["", "8:15\n12:30\n6:01 PM", "08:04:10", "12:00 PM", "25:00", "08:0712:2516:10", "08:03:4617:05:09"],
    [],
    ["Nama:", "Karyawan Uji"],
    ["", "08:27", "17:05"],
  ];
}

function workbookFile(rows: (string | number)[][], format = formatCases[0] as (typeof formatCases)[number]) {
  const workbook = utils.book_new();
  if (format.extension !== "csv") {
    utils.book_append_sheet(workbook, utils.aoa_to_sheet([["Sheet lain"]]), "Ringkasan");
  }
  utils.book_append_sheet(workbook, utils.aoa_to_sheet(rows), "LAP. LOG ABSEN Februari");
  return new File([write(workbook, { bookType: format.bookType, type: "buffer" })], `absensi.${format.extension}`);
}

for (const format of formatCases) {
  test(`Gaji Gueh membaca ${format.extension.toUpperCase()} dan membedakan nama duplikat`, async () => {
    const imported = await readAttendanceFile(workbookFile(attendanceRows(), format));
    assert.equal(imported.period, "2024-02");
    assert.equal(imported.sheetName, format.extension === "csv" ? "Sheet1" : "LAP. LOG ABSEN Februari");
    assert.equal(imported.employees.length, 2);
    const [first, second] = imported.employees;
    assert.equal(first.name, second.name);
    assert.notEqual(first.id, second.id);
    assert.notEqual(first.label, second.label);
    assert.deepEqual(first.punches, {
      1: { clockIn: "08:15", clockOut: "18:01" },
      2: { clockIn: "08:04", clockOut: "" },
      3: { clockIn: "", clockOut: "12:00" },
      5: { clockIn: "08:07", clockOut: "16:10" },
      6: { clockIn: "08:03", clockOut: "17:05" },
    });
    assert.deepEqual(second.punches[1], { clockIn: "08:27", clockOut: "" });
    assert.deepEqual(second.punches[2], { clockIn: "", clockOut: "17:05" });
  });
}

test("Gaji Gueh membiarkan periode kosong bila tidak terbaca", async () => {
  for (const period of ["", "2024-13-01 ~ 2024-13-31", "2025-02-01 ~ 2025-02-29", "2024-02-15 ~ 2024-02-01"]) {
    const imported = await readAttendanceFile(workbookFile(attendanceRows(period)));
    assert.equal(imported.period, "");
    assert.equal(imported.employees.length, 2);
  }
});

test("Gaji Gueh memberikan pesan untuk format laporan yang salah", async () => {
  await assert.rejects(readAttendanceFile(new File(["teks"], "absen.txt")), /berformat XLS/);
  await assert.rejects(readAttendanceFile(workbookFile([["Tanggal", ...Array(31).fill(1)]])), /Baris tanggal/);
  await assert.rejects(readAttendanceFile(workbookFile(attendanceRows().slice(0, 3))), /Nama karyawan/);
});

test("Gaji Gueh membentuk kalender Februari kabisat dan status bawaan", () => {
  const days = createAttendanceDays("2024-02");
  assert.equal(days.length, 29);
  assert.equal(days[0].weekday, 4);
  assert.equal(days[3].status, "libur");
  assert.equal(days[2].status, "kerja");
  assert.equal(days[28].day, 29);
  assert.equal(createAttendanceDays("2025-02").length, 28);
  assert.deepEqual(createAttendanceDays("2024-13"), []);
});

test("Gaji Gueh membulatkan lembur harian ke 30 menit terdekat tanpa membulatkan telat dan potongan", () => {
  const days = createAttendanceDays("2024-02").slice(0, 8);
  Object.assign(days[0], { clockIn: "08:15", clockOut: "15:45" });
  Object.assign(days[1], { clockOut: "18:00" });
  Object.assign(days[2], { clockOut: "17:01" });
  Object.assign(days[3], { clockIn: "10:00", clockOut: "23:00" });
  Object.assign(days[4], { clockOut: "02:00", nextDay: true });
  Object.assign(days[5], { status: "tidak-masuk", clockIn: "09:00", clockOut: "22:00" });
  Object.assign(days[6], { status: "cuti-dibayar", clockIn: "09:00", clockOut: "22:00" });
  Object.assign(days[7], { clockOut: "18:24" });

  const salary = 3_000_001;
  const result = calculatePayroll(days, salary);
  assert.equal(result.activeDays, 7);
  assert.equal(result.activeMinutes, 3300);
  assert.deepEqual(result.daily.map((day) => day.overtime), [0, 0, 120, 0, 600, 0, 0, 150]);
  assert.deepEqual(result.daily.map((day) => day.absent), [0, 0, 0, 0, 0, 480, 0, 0]);
  assert.equal(result.lateMinutes, 15);
  assert.equal(result.overtimeMinutes, 870);
  assert.equal(result.absentMinutes, 480);
  assert.equal(result.rate, salary / 3300);
  assert.equal(result.lateDeduction, 15 * result.rate * 2);
  assert.equal(result.finalSalary, salary - 15 * result.rate * 2 - 480 * result.rate + 870 * result.rate);

  const adjusted = calculatePayroll(days, salary, { bonus: 200000, kasbon: 125000 });
  assert.equal(adjusted.finalSalary, result.finalSalary + 200000 - 125000);
  assert.equal(adjusted.rate, result.rate);
  assert.equal(adjusted.lateDeduction, result.lateDeduction);
  assert.equal(adjusted.absenceDeduction, result.absenceDeduction);
  assert.equal(adjusted.overtimePay, result.overtimePay);
});

test("Gaji Gueh menerapkan bonus dan kasbon secara terpisah serta menolak nominal tidak valid", () => {
  const days = createAttendanceDays("2026-11");
  const salary = 3000000;
  assert.equal(calculatePayroll(days, salary, { bonus: 250000 }).finalSalary, 3250000);
  assert.equal(calculatePayroll(days, salary, { kasbon: 100000 }).finalSalary, 2900000);
  assert.equal(calculatePayroll(days, salary, { kasbon: 3100000 }).finalSalary, -100000);
  assert.equal(calculatePayroll(days, salary, { bonus: -100, kasbon: Infinity }).finalSalary, salary);
});

test("Gaji Gueh mempertahankan gaji pokok saat menit aktif nol", () => {
  const holidays = createAttendanceDays("2024-02").map((day) => ({ ...day, status: "libur" as const }));
  const result = calculatePayroll(holidays, 3000000);
  assert.equal(result.activeMinutes, 0);
  assert.equal(result.rate, 0);
  assert.equal(result.finalSalary, 3000000);
});

test("saved payroll retains overtime notes and rejects malformed snapshots before opening", () => {
  const snapshot = { period: "2026-11", employee: null, excelActiveDays: null, days: createAttendanceDays("2026-11"),
    amounts: { salary: "3000000", bonus: "100000", kasbon: "50000" }, formulaVersion: "2026-12-round30-late2" };
  Object.assign(snapshot.days[1], { clockOut: "18:24", overtimeNote: "Edit video campaign" });
  assert.equal(isPayrollSnapshot(JSON.parse(JSON.stringify(snapshot))), true);
  assert.equal(calculatePayroll(snapshot.days, 3000000).daily[1].overtimeNote, "Edit video campaign");
  assert.equal(isPayrollSnapshot({ ...snapshot, days: [{ ...snapshot.days[0], day: 99 }] }), false);
  assert.equal(isPayrollSnapshot({ ...snapshot, amounts: { ...snapshot.amounts, salary: "Infinity" } }), false);
  assert.equal(isPayrollSnapshot({ ...snapshot, formulaVersion: "unknown" }), false);
  assert.equal(isPayrollSnapshot({ ...snapshot, days: snapshot.days.map((day) => ({ ...day, overtimeNote: {} })) }), false);
});
