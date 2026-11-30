"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { jakartaDateKey } from "@/lib/campaign-timeline";
import { readAttendanceFile, type AttendanceWorkbook } from "@/lib/gaji-gueh-import";
import {
  attendanceStatusLabels, calculatePayroll, createAttendanceDays, isAttendancePeriod,
  type AttendanceDay, type AttendanceStatus,
} from "@/lib/gaji-gueh";
import { Icon, PageHeading, rupiah } from "./ui";
import styles from "./gaji-gueh.module.css";

type Recap = {
  period: string;
  employee: { id: string; name: string } | null;
  excelActiveDays: number | null;
  days: AttendanceDay[];
};

type ImportState =
  | { status: "idle" }
  | { status: "reading"; fileName: string }
  | { status: "error"; fileName: string; message: string }
  | { status: "ready"; fileName: string; workbook: AttendanceWorkbook };

type Payroll = ReturnType<typeof calculatePayroll>;

const weekdays = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const monthFormatter = new Intl.DateTimeFormat("id-ID", { month: "long", timeZone: "UTC" });
const months = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, "0"),
  label: monthFormatter.format(new Date(Date.UTC(2024, index, 1))),
}));
const number = new Intl.NumberFormat("id-ID");
const statusOptions = Object.entries(attendanceStatusLabels);

function formatPeriod(period: string) {
  if (!isAttendancePeriod(period)) return "—";
  const [year, month] = period.split("-");
  return `${months[Number(month) - 1].label} ${year}`;
}

function blankRecap(period: string): Recap {
  return { period, employee: null, excelActiveDays: null, days: createAttendanceDays(period) };
}

export function GajiGuehView() {
  const [recap, setRecap] = useState(() => blankRecap(jakartaDateKey().slice(0, 7)));
  const [month, setMonth] = useState(() => recap.period.slice(5));
  const [year, setYear] = useState(() => recap.period.slice(0, 4));
  const [salary, setSalary] = useState("");
  const [importState, setImportState] = useState<ImportState>({ status: "idle" });
  const [selectedId, setSelectedId] = useState("");
  const [appliedMessage, setAppliedMessage] = useState("");
  const [periodError, setPeriodError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLSelectElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const importVersion = useRef(0);

  const workbook = importState.status === "ready" ? importState.workbook : null;
  const selected = workbook?.employees.find((employee) => employee.id === selectedId);
  const fileName = importState.status === "idle" ? "" : importState.fileName;
  const draftPeriod = `${year}-${month}`;
  const periodLabel = formatPeriod(recap.period);
  const validSalary = Number.isFinite(Number(salary)) && Number(salary) >= 0;
  const result = calculatePayroll(recap.days, Number(salary));
  const canPrint = recap.days.length > 0 && validSalary;

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    const version = ++importVersion.current;
    setImportState({ status: "reading", fileName: file.name });
    setSelectedId("");
    setAppliedMessage("");
    setPeriodError(false);
    setSalary("");
    setMonth("");
    setYear("");
    setRecap(blankRecap(""));

    try {
      const data = await readAttendanceFile(file);
      if (version !== importVersion.current) return;
      setImportState({ status: "ready", fileName: file.name, workbook: data });
      setYear(data.period.slice(0, 4));
      setMonth(data.period.slice(5));
    } catch (error) {
      if (version !== importVersion.current) return;
      setImportState({
        status: "error",
        fileName: file.name,
        message: error instanceof Error ? error.message : "File absensi tidak dapat dibaca.",
      });
    }
  }

  function validatePeriod(period: string) {
    if (isAttendancePeriod(period)) return true;
    setPeriodError(true);
    if (month) yearRef.current?.focus();
    else monthRef.current?.focus();
    return false;
  }

  function applyEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workbook || !selected) return;
    const period = workbook.period || draftPeriod;
    if (!validatePeriod(period)) return;

    const days = createAttendanceDays(period, selected.punches);
    const workedDays = days.filter((day) => day.status === "kerja");
    const filledDays = days.filter((day) => day.clockIn || day.clockOut).length;
    const emptyWorkingDays = workedDays.filter((day) => !day.clockIn && !day.clockOut).length;
    setRecap({ period, employee: { id: selected.id, name: selected.name }, excelActiveDays: workedDays.length, days });
    setYear(period.slice(0, 4));
    setMonth(period.slice(5));
    setPeriodError(false);
    if (recap.employee?.id !== selected.id) setSalary("");
    setAppliedMessage(`Data ${selected.name} dimasukkan. ${filledDays} tanggal berisi jam dan ${emptyWorkingDays} hari kerja tanpa catatan jam.`);
  }

  function rebuildDays() {
    if (!validatePeriod(draftPeriod)) return;
    setRecap((current) => ({
      ...current,
      period: draftPeriod,
      excelActiveDays: draftPeriod === current.period ? current.excelActiveDays : null,
      days: createAttendanceDays(draftPeriod),
    }));
    setPeriodError(false);
    setAppliedMessage("");
  }

  function clearDays() {
    setRecap((current) => ({ ...current, days: createAttendanceDays(current.period) }));
    setAppliedMessage("");
  }

  function updateDay(day: number, patch: Partial<Pick<AttendanceDay, "status" | "clockIn" | "clockOut" | "nextDay">>) {
    setRecap((current) => ({
      ...current,
      days: current.days.map((row) => row.day === day ? { ...row, ...patch } : row),
    }));
  }

  return (
    <div className={styles.view}>
      <PageHeading
        title="Gaji Gueh"
        description="Hitung gaji dari laporan absensi dan koreksi rekap harian."
        action={
          <button type="button" className="button button-primary" onClick={() => window.print()} disabled={!canPrint}>
            <Printer size={15} aria-hidden="true" /> Cetak / Simpan PDF
          </button>
        }
      />

      <div className={styles.setup}>
        <section className="card" aria-labelledby="gaji-import-title">
          <header className="card-header">
            <h2 id="gaji-import-title" className={`card-title ${styles.sectionTitle}`}><Icon name="upload" /> Impor absensi Excel</h2>
          </header>
          <div className={styles.fileControl}>
            <button type="button" className="button button-soft" onClick={() => inputRef.current?.click()}>Pilih file absensi</button>
            <span title={fileName || undefined}>{fileName || "XLS, XLSX, XLSM, CSV"}</span>
            <input ref={inputRef} type="file" accept=".xls,.xlsx,.xlsm,.csv" aria-label="File absensi" hidden onChange={(event) => void chooseFile(event)} />
          </div>
          <form className={styles.importForm} onSubmit={applyEmployee}>
            <div className="form-field">
              <label htmlFor="gaji-employee">Pilih nama</label>
              <select
                id="gaji-employee" className="modal-input" value={selectedId} disabled={!workbook}
                onChange={(event) => { setSelectedId(event.target.value); setAppliedMessage(""); }}
              >
                <option value="">Pilih karyawan</option>
                {workbook?.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
              </select>
            </div>
            <button type="submit" className="button button-primary" disabled={!selected}>Masukkan Data</button>
          </form>
          {importState.status === "reading" && <p className={styles.importNote} role="status">Membaca file absensi…</p>}
          {importState.status === "error" && <p className={`${styles.importNote} ${styles.error}`} role="alert">{importState.message}</p>}
          {workbook && (
            <p className={styles.importNote} role="status">
              {appliedMessage || `Sheet ${workbook.sheetName} · ${number.format(workbook.employees.length)} nama${workbook.period ? ` · ${formatPeriod(workbook.period)}` : ""}`}
              {!workbook.period && !isAttendancePeriod(draftPeriod) && <span> Periode belum terbaca. Isi bulan dan tahun di Pengaturan Gaji.</span>}
            </p>
          )}
        </section>

        <section className="card" aria-labelledby="gaji-settings-title">
          <header className="card-header">
            <h2 id="gaji-settings-title" className={`card-title ${styles.sectionTitle}`}><Icon name="wallet" /> Pengaturan Gaji</h2>
          </header>
          <div className={styles.settingsFields}>
            <div className="form-field">
              <label htmlFor="gaji-base-salary">Gaji pokok (Rp)</label>
              <input
                id="gaji-base-salary" className="input" type="number" min="0" step="any" inputMode="decimal" autoComplete="off"
                value={salary} placeholder="0" aria-invalid={!validSalary} aria-describedby={!validSalary ? "gaji-salary-error" : undefined}
                onChange={(event) => setSalary(event.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="gaji-month">Bulan</label>
              <select
                ref={monthRef} id="gaji-month" className="modal-input" value={month}
                aria-invalid={periodError && !month} aria-describedby={periodError ? "gaji-period-error" : undefined}
                onChange={(event) => { setMonth(event.target.value); setPeriodError(false); }}
              >
                <option value="">Pilih bulan</option>
                {months.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="gaji-year">Tahun</label>
              <input
                ref={yearRef} id="gaji-year" className="input" type="text" inputMode="numeric" maxLength={4} value={year}
                placeholder="YYYY" autoComplete="off" aria-invalid={periodError && !/^[1-9]\d{3}$/.test(year)}
                aria-describedby={periodError ? "gaji-period-error" : undefined}
                onChange={(event) => { setYear(event.target.value.replace(/\D/g, "")); setPeriodError(false); }}
              />
            </div>
          </div>
          {!validSalary && <p id="gaji-salary-error" className={`${styles.importNote} ${styles.error}`} role="alert">Masukkan nominal gaji nol atau lebih.</p>}
          {periodError && <p id="gaji-period-error" className={`${styles.importNote} ${styles.error}`} role="alert">Pilih bulan dan isi tahun dengan empat angka.</p>}
          <dl className={styles.recapInfo}>
            <div><dt>Nama</dt><dd>{recap.employee?.name ?? "—"}</dd></div>
            <div><dt>Periode rekap</dt><dd>{periodLabel}</dd></div>
            <div><dt>Hari aktif</dt><dd>{number.format(result.activeDays)}</dd></div>
          </dl>
        </section>
      </div>

      <section className={`card ${styles.tableCard}`} aria-labelledby="gaji-attendance-title">
        <header className={`card-header ${styles.tableHeader}`}>
          <div>
            <h2 id="gaji-attendance-title" className={`card-title ${styles.sectionTitle}`}><Icon name="calendar" /> Rekap Absensi Harian</h2>
            <p className="card-subtitle">Tanggal tanpa catatan jam mengikuti status yang dipilih.<span className={styles.scrollHint}> Geser tabel untuk melihat kolom lainnya.</span></p>
          </div>
          <div className={styles.actions}>
            <button type="button" className="button button-soft button-sm" onClick={rebuildDays}><Icon name="restore" size={14} /> Buat ulang tanggal</button>
            <button type="button" className="button button-ghost button-sm" disabled={!recap.days.length} onClick={clearDays}>Kosongkan rekap</button>
          </div>
        </header>
        {recap.days.length ? (
          <div className={`table-wrap ${styles.attendanceScroll}`} role="region" aria-labelledby="gaji-attendance-title" tabIndex={0}>
            <table className={`data-table ${styles.attendanceTable}`} aria-labelledby="gaji-attendance-title">
              <thead>
                <tr>
                  <th scope="col">Tanggal</th><th scope="col">Hari</th><th scope="col">Status</th><th scope="col">Masuk</th><th scope="col">Pulang</th>
                  <th scope="col" className={styles.center}>Pulang besok</th>
                  <th scope="col" className={styles.numeric}>Telat (mnt)</th>
                  <th scope="col" className={styles.numeric}>Lembur (mnt)</th>
                  <th scope="col" className={styles.numeric}>Absen (mnt)</th>
                </tr>
              </thead>
              <tbody>
                {result.daily.map((row) => (
                  <tr key={row.day} className={row.status === "libur" ? styles.holiday : undefined}>
                    <th scope="row">{row.day}</th>
                    <td>{weekdays[row.weekday]}</td>
                    <td>
                      <select
                        className="modal-input" value={row.status} aria-label={`Status tanggal ${row.day}`}
                        onChange={(event) => updateDay(row.day, { status: event.target.value as AttendanceStatus })}
                      >
                        {statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </td>
                    <td>
                      <input
                        className="input" type="time" value={row.clockIn} disabled={row.status !== "kerja"} aria-label={`Jam masuk tanggal ${row.day}`}
                        onChange={(event) => updateDay(row.day, { clockIn: event.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        className="input" type="time" value={row.clockOut} disabled={row.status !== "kerja"} aria-label={`Jam pulang tanggal ${row.day}`}
                        onChange={(event) => {
                          const clockOut = event.target.value;
                          updateDay(row.day, { clockOut, nextDay: Boolean(clockOut) && row.nextDay });
                        }}
                      />
                    </td>
                    <td className={styles.center}>
                      <input
                        className={styles.checkbox} type="checkbox" checked={row.nextDay} disabled={row.status !== "kerja" || !row.clockOut}
                        aria-label={`Pulang besok tanggal ${row.day}`} onChange={(event) => updateDay(row.day, { nextDay: event.target.checked })}
                      />
                    </td>
                    <td className={styles.numeric}>{row.late}</td>
                    <td className={styles.numeric}>{row.overtime}</td>
                    <td className={styles.numeric}>{row.absent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={styles.empty}>Masukkan data absensi atau pilih periode dan buat ulang tanggal.</p>}
      </section>

      {recap.days.length > 0 && (
        <>
          <section className="card" aria-labelledby="gaji-result-title">
            <header className="card-header">
              <h2 id="gaji-result-title" className={`card-title ${styles.sectionTitle}`}><Icon name="wallet" /> Hasil perhitungan</h2>
            </header>
            <PayrollSummary result={result} excelActiveDays={recap.excelActiveDays} />
            <details className={styles.formula}>
              <summary>Rincian rumus</summary>
              <PayrollFormula result={result} />
            </details>
          </section>
          <section className={`card ${styles.tableCard}`} aria-labelledby="gaji-details-title">
            <header className={`card-header ${styles.tableHeader}`}>
              <h2 id="gaji-details-title" className="card-title">Detail absensi</h2>
            </header>
            <AttendanceDetails daily={result.daily} />
          </section>
          {canPrint && typeof document !== "undefined" && createPortal(
            <div className={styles.print}>
              <section>
                <header className={styles.printHeader}>
                  <h1>Gaji Gueh</h1>
                  <p>Rekap gaji dan absensi · {periodLabel}</p>
                  {recap.employee && <strong>{recap.employee.name}</strong>}
                </header>
                <PayrollSummary result={result} excelActiveDays={recap.excelActiveDays} />
                <div className={styles.formula}>
                  <h2>Rincian rumus</h2>
                  <PayrollFormula result={result} />
                </div>
              </section>
              <section className={styles.printDetails}>
                <h2>Detail absensi</h2>
                <AttendanceDetails daily={result.daily} />
              </section>
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  );
}

function PayrollSummary({ result, excelActiveDays }: { result: Payroll; excelActiveDays: number | null }) {
  const minutes = (value: number) => `${number.format(value)} menit`;
  const metrics = [
    { label: "Gaji pokok", value: rupiah(result.salary) },
    { label: "Nilai 1 menit", value: rupiah(result.rate) },
    { label: "Total menit aktif", value: minutes(result.activeMinutes) },
    { label: "Hari aktif Excel", value: excelActiveDays === null ? "—" : `${number.format(excelActiveDays)} hari` },
    { label: "Hari aktif dari rekap", value: `${number.format(result.activeDays)} hari` },
    { label: "Total telat", value: minutes(result.lateMinutes), detail: `Potongan ${rupiah(result.lateDeduction)}` },
    { label: "Total lembur valid", value: minutes(result.overtimeMinutes), detail: `Tambahan ${rupiah(result.overtimePay)}` },
    { label: "Tidak masuk", value: minutes(result.absentMinutes), detail: `Potongan ${rupiah(result.absenceDeduction)}` },
  ];
  return (
    <dl className={styles.summary}>
      <div className={styles.total}><dt>Gaji akhir</dt><dd>{rupiah(result.finalSalary)}</dd></div>
      {metrics.map(({ label, value, detail }) => (
        <div key={label} className={styles.metric}>
          <dt>{label}</dt><dd>{value}</dd>{detail && <dd className={styles.metricDetail}>{detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

function PayrollFormula({ result }: { result: Payroll }) {
  return (
    <div className={styles.formulaBody}>
      <ul>
        <li>Nilai 1 menit = {result.activeMinutes ? `${rupiah(result.salary)} ÷ ${number.format(result.activeMinutes)} = ` : ""}<strong>{rupiah(result.rate)}</strong></li>
        <li>Potongan telat = {number.format(result.lateMinutes)} menit × tarif per menit = <strong>{rupiah(result.lateDeduction)}</strong></li>
        <li>Potongan tidak masuk = {number.format(result.absentMinutes)} menit × tarif per menit = <strong>{rupiah(result.absenceDeduction)}</strong></li>
        <li>Tambahan lembur = {number.format(result.overtimeMinutes)} menit × tarif per menit = <strong>{rupiah(result.overtimePay)}</strong></li>
        <li>Gaji akhir = {rupiah(result.salary)} − {rupiah(result.lateDeduction)} − {rupiah(result.absenceDeduction)} + {rupiah(result.overtimePay)} = <strong>{rupiah(result.finalSalary)}</strong></li>
      </ul>
      <p>Jam masuk 08.00. Jam pulang normal 16.00 Senin–Jumat dan 15.00 Sabtu. Jika jam pulang lewat lebih dari 120 menit, lembur dihitung sejak jam pulang normal.</p>
      <p>Nilai rupiah dibulatkan saat ditampilkan.</p>
    </div>
  );
}

function AttendanceDetails({ daily }: { daily: Payroll["daily"] }) {
  const rows = daily.filter((row) => row.status === "tidak-masuk" || row.status === "cuti-dibayar" ||
    (row.status === "kerja" && (row.clockIn || row.clockOut)));
  if (!rows.length) return <p className={styles.empty}>Belum ada jam absensi, cuti, atau hari tidak masuk.</p>;
  return (
    <div className="table-wrap">
      <table className={`data-table ${styles.detailTable}`}>
        <thead>
          <tr>
            <th scope="col">Tanggal</th><th scope="col">Keterangan</th>
            <th scope="col" className={styles.numeric}>Telat (mnt)</th>
            <th scope="col" className={styles.numeric}>Lembur (mnt)</th>
            <th scope="col" className={styles.numeric}>Absen (mnt)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.day}>
              <th scope="row">{row.day} · {weekdays[row.weekday]}</th>
              <td>{row.status === "kerja" ? `${row.clockIn || "—"} – ${row.clockOut || "—"}${row.nextDay ? " (+1 hari)" : ""}` : attendanceStatusLabels[row.status]}</td>
              <td className={styles.numeric}>{row.late}</td>
              <td className={styles.numeric}>{row.overtime}</td>
              <td className={styles.numeric}>{row.absent}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
