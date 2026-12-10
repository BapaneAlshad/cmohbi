"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { jakartaDateKey } from "@/lib/campaign-timeline";
import { readAttendanceFile, type AttendanceEmployee } from "@/lib/gaji-gueh-import";
import { deleteAttendance, listAttendancePeriods, loadAttendance, saveAttendance, type SavedAttendance } from "@/lib/supabase/gaji-attendance-data";
import {
  attendanceStatusLabels, calculatePayroll, createAttendanceDays, isAttendancePeriod, isPayrollAmount,
  type AttendanceDay, type AttendanceStatus,
} from "@/lib/gaji-gueh";
import { Icon, PageHeading, rupiah } from "./ui";
import styles from "./gaji-gueh.module.css";
import { listPayrollRecaps, loadPayrollRecap, persistPayrollRecap, type PayrollRecapEntry, type SavedPayrollRecap, type PayrollSnapshot } from "@/lib/supabase/payroll-recaps";

type Recap = {
  period: string;
  employee: { id: string; name: string } | null;
  excelActiveDays: number | null;
  days: AttendanceDay[];
};

type AttendanceLibrary = { periods: string[]; report: SavedAttendance | null };
type PendingImport = { fileName: string; employees: AttendanceEmployee[]; year: string; month: string };

type Payroll = ReturnType<typeof calculatePayroll>;

const weekdays = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const monthFormatter = new Intl.DateTimeFormat("id-ID", { month: "long", timeZone: "UTC" });
const months = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, "0"),
  label: monthFormatter.format(new Date(Date.UTC(2024, index, 1))),
}));
const number = new Intl.NumberFormat("id-ID");
const statusOptions = Object.entries(attendanceStatusLabels);
const emptyAmounts = { salary: "", bonus: "", kasbon: "" };
const amountFields = [
  { key: "salary", id: "gaji-base-salary", label: "Gaji pokok (Rp)" },
  { key: "bonus", id: "gaji-bonus", label: "Bonus (Rp)" },
  { key: "kasbon", id: "gaji-kasbon", label: "Kasbon (Rp)" },
] as const;

function formatPeriod(period: string) {
  if (!isAttendancePeriod(period)) return "—";
  const [year, month] = period.split("-");
  return `${months[Number(month) - 1].label} ${year}`;
}

function blankRecap(period: string): Recap {
  return { period, employee: null, excelActiveDays: null, days: createAttendanceDays(period) };
}

async function readAttendanceLibrary(client: SupabaseClient, workspaceId: string, preferredPeriod?: string): Promise<AttendanceLibrary> {
  const periods = await listAttendancePeriods(client, workspaceId);
  const period = preferredPeriod && periods.includes(preferredPeriod) ? preferredPeriod : periods[0];
  const report = period ? await loadAttendance(client, workspaceId, period) : null;
  return { periods, report };
}

export function GajiGuehView({ client, workspaceId, canManage }: {
  client: SupabaseClient | null;
  workspaceId?: string;
  canManage: boolean;
}) {
  const [library, setLibrary] = useState<AttendanceLibrary>({ periods: [], report: null });
  const [busy, setBusy] = useState(Boolean(client && workspaceId));
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [savedRecaps, setSavedRecaps] = useState<PayrollRecapEntry[]>([]);
  const [selectedRecap, setSelectedRecap] = useState<SavedPayrollRecap | null>(null);
  const [currentUserId, setCurrentUserId] = useState("");
  const [archiveError, setArchiveError] = useState("");
  const [calculatorVersion, setCalculatorVersion] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const { report, periods } = library;
  const connected = Boolean(client && workspaceId);
  const canImport = canManage && connected;

  useEffect(() => {
    if (!client || !workspaceId) return;
    let mounted = true;
    void readAttendanceLibrary(client, workspaceId)
      .then((result) => { if (mounted) setLibrary(result); })
      .catch((failure: Error) => { if (mounted) setError(failure.message); })
      .finally(() => { if (mounted) setBusy(false); });
    return () => { mounted = false; };
  }, [client, workspaceId]);

  useEffect(() => {
    if (!client || !workspaceId) return;
    let active = true;
    void Promise.all([client.auth.getUser(), listPayrollRecaps(client, workspaceId)])
      .then(([auth, rows]) => {
        if (!active) return;
        if (auth.error || !auth.data.user) throw new Error("Masuk kembali untuk menyimpan rekap pribadi.");
        setCurrentUserId(auth.data.user.id);
        setSavedRecaps(rows);
      }).catch((failure: Error) => { if (active) setArchiveError(failure.message); });
    return () => { active = false; };
  }, [client, workspaceId]);

  async function saveRecap(snapshot: PayrollSnapshot) {
    if (!client || !workspaceId || !currentUserId) throw new Error("Masuk kembali untuk menyimpan rekap.");
    const saved = await persistPayrollRecap(client, workspaceId, snapshot, selectedRecap);
    setSelectedRecap(saved);
    setSavedRecaps((rows) => [saved, ...rows.filter((row) => row.id !== saved.id)]);
    setArchiveError("");
  }

  async function run(action: (client: SupabaseClient, workspaceId: string) => Promise<void>) {
    if (!client || !workspaceId || busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action(client, workspaceId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Gagal mengakses data absensi.");
    } finally {
      setBusy(false);
    }
  }

  async function persistReport(db: SupabaseClient, workspace: string, period: string, employees: AttendanceEmployee[]) {
    const saved = await saveAttendance(db, workspace, period, employees);
    setLibrary((current) => ({ periods: [...new Set([...current.periods, period])].sort().reverse(), report: saved }));
    setPending(null);
    setStatus(`Absensi ${formatPeriod(period)} tersimpan.`);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!canImport || !file || busy) return;
    setPending(null);
    void run(async (db, workspace) => {
      const { period, employees } = await readAttendanceFile(file);
      if (period) await persistReport(db, workspace, period, employees);
      else setPending({ fileName: file.name, employees, year: "", month: "" });
    });
  }

  function savePending(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canImport || !pending) return;
    const period = `${pending.year}-${pending.month}`;
    if (!isAttendancePeriod(period)) return;
    void run((db, workspace) => persistReport(db, workspace, period, pending.employees));
  }

  function removeReport() {
    if (!canImport || !report || busy) return;
    if (!window.confirm(`Hapus data absensi ${formatPeriod(report.period)} dari workspace?`)) return;
    void run(async (db, workspace) => {
      const deleted = await deleteAttendance(db, workspace, report.id);
      if (!deleted) {
        setLibrary(await readAttendanceLibrary(db, workspace, report.period));
        throw new Error("Penghapusan tidak berhasil. Daftar absensi sudah diperbarui.");
      }
      setLibrary((current) => ({ periods: current.periods.filter((period) => period !== report.period), report: null }));
      setStatus(`Absensi ${formatPeriod(report.period)} dihapus.`);
      setLibrary(await readAttendanceLibrary(db, workspace));
    });
  }

  const panel = (
    <section className="card" aria-labelledby="gaji-library-title" aria-busy={busy}>
      <header className={`card-header ${styles.libraryHeader}`}>
        <h2 id="gaji-library-title" className={`card-title ${styles.sectionTitle}`}><Icon name="calendar" /> Data absensi workspace</h2>
        {connected && (
          <button type="button" className="button button-soft button-sm" disabled={busy} onClick={() => void run(async (db, workspace) => {
            setLibrary(await readAttendanceLibrary(db, workspace, report?.period));
          })}>
            <Icon name="restore" size={14} /> Segarkan
          </button>
        )}
      </header>
      <div className="form-field">
        <label htmlFor="gaji-report-period">Periode absensi tersimpan</label>
        <select id="gaji-report-period" className="modal-input" value={report?.period ?? ""} disabled={busy || !periods.length}
          onChange={(event) => {
            const period = event.target.value;
            void run(async (db, workspace) => {
              const next = await loadAttendance(db, workspace, period);
              if (!next) {
                setLibrary(await readAttendanceLibrary(db, workspace));
                throw new Error("Periode absensi itu sudah tidak tersedia.");
              }
              setLibrary((current) => ({ ...current, report: next }));
            });
          }}
        >
          <option value="" disabled>{periods.length ? "Pilih periode" : "Belum ada absensi tersimpan"}</option>
          {periods.map((period) => <option key={period} value={period}>{formatPeriod(period)}</option>)}
        </select>
      </div>
      {canImport && (
        <div className={`${styles.actions} ${styles.libraryActions}`}>
          <button type="button" className="button button-primary button-sm" disabled={busy} onClick={() => inputRef.current?.click()}>
            <Icon name="upload" size={14} /> Impor absensi
          </button>
          <input ref={inputRef} type="file" accept=".xls,.xlsx,.xlsm,.csv" aria-label="File absensi" hidden onChange={chooseFile} />
          {report && <button type="button" className="button button-ghost button-sm" disabled={busy} onClick={removeReport}>
            <Icon name="trash" size={14} /> Hapus periode
          </button>}
        </div>
      )}
      {canImport && pending && (
        <form className={styles.pendingImport} onSubmit={savePending}>
          <p className={styles.importNote}>Pilih periode untuk menyimpan {pending.fileName}.</p>
          <div className={styles.importForm}>
            <div className="form-field">
              <label htmlFor="gaji-import-month">Bulan file</label>
              <select id="gaji-import-month" className="modal-input" value={pending.month} disabled={busy}
                onChange={(event) => setPending({ ...pending, month: event.target.value })}>
                <option value="">Pilih bulan</option>
                {months.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="gaji-import-year">Tahun file</label>
              <input id="gaji-import-year" className="input" inputMode="numeric" maxLength={4} value={pending.year} disabled={busy}
                onChange={(event) => setPending({ ...pending, year: event.target.value.replace(/\D/g, "") })} />
            </div>
          </div>
          <div className={styles.actions}>
            <button type="submit" className="button button-primary button-sm" disabled={busy || !isAttendancePeriod(`${pending.year}-${pending.month}`)}>Simpan absensi</button>
            <button type="button" className="button button-ghost button-sm" disabled={busy} onClick={() => setPending(null)}>Batal</button>
          </div>
        </form>
      )}
      {busy && <p className={styles.importNote} role="status">Memproses data absensi…</p>}
      {!connected && <p className={styles.importNote}>Data absensi workspace tersedia saat masuk dengan akun Ngapaya.</p>}
      {status && <p className={styles.importNote} role="status">{status}</p>}
      {error && <p className={`${styles.importNote} ${styles.error}`} role="alert">{error}</p>}
    </section>
  );

  const archivePanel = connected && (
    <section className="card" aria-labelledby="gaji-archive-title">
      <header className={`card-header ${styles.libraryHeader}`}>
        <h2 id="gaji-archive-title" className="card-title">{canManage ? "Rekap gaji tim" : "Rekap gaji saya"}</h2>
        <button type="button" className="button button-soft button-sm" disabled={busy} onClick={() => void run(async (db, workspace) => {
          setSavedRecaps(await listPayrollRecaps(db, workspace)); setArchiveError("");
        })}>Segarkan rekap</button>
      </header>
      <div className={styles.archiveControls}>
        <div className="form-field">
          <label htmlFor="gaji-saved-recap">Buka rekap tersimpan</label>
          <select id="gaji-saved-recap" className="modal-input" value={selectedRecap?.id ?? ""} disabled={busy}
            onChange={(event) => {
              const id = event.target.value;
              if (!id || !window.confirm("Buka rekap tersimpan? Perubahan yang belum disimpan akan diganti.")) return;
              void run(async (db, workspace) => { setSelectedRecap(await loadPayrollRecap(db, workspace, id)); setCalculatorVersion((v) => v + 1); });
            }}>
            <option value="">Pilih rekap</option>
            {savedRecaps.map((entry) => <option key={entry.id} value={entry.id}>
              {formatPeriod(entry.period)} · {entry.employee_name}{canManage ? ` · ${entry.owner?.full_name ?? "Anggota"}` : ""}
            </option>)}
          </select>
        </div>
        <button type="button" className="button button-soft" disabled={busy} onClick={() => {
          if (!window.confirm("Mulai rekap baru? Perubahan yang belum disimpan akan diganti.")) return;
          setSelectedRecap(null); setCalculatorVersion((v) => v + 1);
        }}>Rekap baru</button>
      </div>
      {!savedRecaps.length && !archiveError && <p className={styles.importNote}>Belum ada rekap gaji tersimpan.</p>}
      {archiveError && <p className={`${styles.importNote} ${styles.error}`} role="alert">{archiveError}</p>}
    </section>
  );
  return <PayrollCalculator key={`${report?.id ?? "manual"}:${calculatorVersion}`} report={report} reportPanel={panel}
    archivePanel={archivePanel} saved={selectedRecap} onSave={saveRecap}
    canSave={connected && Boolean(currentUserId) && (!selectedRecap || selectedRecap.user_id === currentUserId)}
    readOnly={Boolean(selectedRecap && selectedRecap.user_id !== currentUserId)} />;
}

function recapFromEmployee(period: string, employee: AttendanceEmployee): Recap {
  const days = createAttendanceDays(period, employee.punches);
  return { period, employee: { id: employee.id, name: employee.name }, excelActiveDays: days.filter((day) => day.status === "kerja").length, days };
}

function PayrollCalculator({ report, reportPanel, archivePanel, saved, onSave, canSave, readOnly }: {
  report: SavedAttendance | null; reportPanel: ReactNode; archivePanel: ReactNode;
  saved: SavedPayrollRecap | null; onSave: (snapshot: PayrollSnapshot) => Promise<void>; canSave: boolean; readOnly: boolean;
}) {
  const [recap, setRecap] = useState<Recap>(() => {
    if (saved) return saved.snapshot;
    if (!report) return blankRecap(jakartaDateKey().slice(0, 7));
    if (report.employees.length === 1) return recapFromEmployee(report.period, report.employees[0]);
    return { ...blankRecap(report.period), days: [] };
  });
  const [month, setMonth] = useState(() => recap.period.slice(5));
  const [year, setYear] = useState(() => recap.period.slice(0, 4));
  const [amounts, setAmounts] = useState(saved?.snapshot.amounts ?? emptyAmounts);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [periodError, setPeriodError] = useState(false);
  const monthRef = useRef<HTMLSelectElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const employee = report?.employees.find((entry) => entry.id === recap.employee?.id);
  const draftPeriod = `${year}-${month}`;
  const periodLabel = formatPeriod(recap.period);
  const validAmounts = Object.values(amounts).every((value) => isPayrollAmount(Number(value)));
  const result = calculatePayroll(recap.days, Number(amounts.salary), {
    bonus: Number(amounts.bonus),
    kasbon: Number(amounts.kasbon),
  });
  const canPrint = recap.days.length > 0 && validAmounts;

  function selectEmployee(id: string) {
    const next = report?.employees.find((entry) => entry.id === id);
    if (!report || !next) return;
    setAmounts(emptyAmounts);
    setRecap(recapFromEmployee(report.period, next));
  }

  function rebuildDays() {
    if (!isAttendancePeriod(draftPeriod)) {
      setPeriodError(true);
      if (month) yearRef.current?.focus();
      else monthRef.current?.focus();
      return;
    }
    setRecap(blankRecap(draftPeriod));
    setPeriodError(false);
  }
  function updateDay(day: number, patch: Partial<Pick<AttendanceDay, "status" | "clockIn" | "clockOut" | "nextDay" | "overtimeNote">>) {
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

      {archivePanel}
      {saved && <p className={styles.importNote}>{readOnly ? "Rekap milik anggota tim · hanya lihat" : "Rekap pribadi tersimpan"} · {formatPeriod(saved.period)}</p>}

      <fieldset className={styles.editor} disabled={readOnly || saving}>
      <div className={styles.setup}>
        {!saved && reportPanel}
        <section className="card" aria-labelledby="gaji-settings-title">
          <header className="card-header">
            <h2 id="gaji-settings-title" className={`card-title ${styles.sectionTitle}`}><Icon name="wallet" /> Pengaturan Gaji</h2>
          </header>
          <div className={styles.settingsFields}>
            {amountFields.map(({ key, id, label }) => {
              const invalid = !isPayrollAmount(Number(amounts[key]));
              return (
                <div className="form-field" key={id}>
                  <label htmlFor={id}>{label}</label>
                  <input id={id} className="input" type="number" min="0" step="any" inputMode="decimal" autoComplete="off"
                    value={amounts[key]} placeholder="0" aria-invalid={invalid} aria-describedby={invalid ? "gaji-amount-error" : undefined}
                    onChange={(event) => {
                      const value = event.target.value;
                      setAmounts((current) => ({ ...current, [key]: value }));
                    }} />
                </div>
              );
            })}
          </div>
          {!validAmounts && <p id="gaji-amount-error" className={`${styles.importNote} ${styles.error}`} role="alert">Masukkan nominal nol atau lebih.</p>}
          <div className={styles.payrollPeriodFields}>
            {saved ? <p className={styles.importNote}>{recap.employee?.name ?? "Rekap pribadi"} · {periodLabel}</p> : report ? (
              <div className="form-field">
                <label htmlFor="gaji-employee">Pilih nama</label>
                <select id="gaji-employee" className="modal-input" value={recap.employee?.id ?? ""} onChange={(event) => selectEmployee(event.target.value)}>
                  <option value="" disabled>Pilih karyawan</option>
                  {report.employees.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </select>
              </div>
            ) : (
              <>
                <div className="form-field">
                  <label htmlFor="gaji-month">Bulan</label>
                  <select ref={monthRef} id="gaji-month" className="modal-input" value={month}
                    aria-invalid={periodError && !month}
                    onChange={(event) => { setMonth(event.target.value); setPeriodError(false); }}>
                    {months.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="gaji-year">Tahun</label>
                  <input ref={yearRef} id="gaji-year" className="input" inputMode="numeric" maxLength={4} value={year}
                    aria-invalid={periodError && !/^[1-9]\d{3}$/.test(year)} aria-describedby={periodError ? "gaji-period-error" : undefined}
                    onChange={(event) => { setYear(event.target.value.replace(/\D/g, "")); setPeriodError(false); }} />
                </div>
              </>
            )}
          </div>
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
            <p className="card-subtitle">{report ? "Koreksi jam dan status berlaku di kalkulator ini." : "Tanggal tanpa catatan jam mengikuti status yang dipilih."}<span className={styles.scrollHint}> Geser tabel untuk melihat kolom lainnya.</span></p>
          </div>
          <div className={styles.actions}>
            {!saved && report && employee && (
              <button type="button" className="button button-soft button-sm" onClick={() => setRecap(recapFromEmployee(report.period, employee))}>
                <Icon name="restore" size={14} /> Muat ulang jam
              </button>
            )}
            {!saved && !report && <button type="button" className="button button-soft button-sm" onClick={rebuildDays}>
              <Icon name="restore" size={14} /> Buat ulang tanggal
            </button>}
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
                  <th scope="col">Kegiatan lembur</th>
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
                    <td>
                      {row.overtime > 0 ? <textarea className={`input ${styles.overtimeNote}`} rows={2} maxLength={1000}
                        aria-label={`Kegiatan lembur tanggal ${row.day}`} placeholder="Contoh: edit video campaign"
                        value={row.overtimeNote ?? ""} onChange={(event) => updateDay(row.day, { overtimeNote: event.target.value })} /> : "—"}
                    </td>
                    <td className={styles.numeric}>{row.absent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={styles.empty}>Pilih nama untuk membuka rekap harian.</p>}
      </section>
      </fieldset>
      {canSave && <div className={styles.actions}>
        <button type="button" className="button button-primary" disabled={!canPrint || saving} onClick={() => {
          setSaving(true); setSaveMessage(""); setSaveError("");
          const snapshot: PayrollSnapshot = { ...recap, amounts, formulaVersion: "2026-12-round30-late2",
            days: recap.days.map((day) => ({ ...day, overtimeNote: result.daily.find((row) => row.day === day.day)?.overtime ? (day.overtimeNote ?? "").trim() : "" })) };
          void onSave(snapshot).then(() => setSaveMessage("Rekap gaji berhasil disimpan."))
            .catch((failure: Error) => setSaveError(failure.message)).finally(() => setSaving(false));
        }}>{saving ? "Menyimpan…" : saved ? "Simpan perubahan rekap" : "Simpan rekap gaji"}</button>
      </div>}
      {saveMessage && <p className={styles.importNote} role="status">{saveMessage}</p>}
      {saveError && <p className={`${styles.importNote} ${styles.error}`} role="alert">{saveError}</p>}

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
                <PayrollPrintHeader periodLabel={periodLabel} employeeName={recap.employee?.name} />
                <PayrollSummary result={result} excelActiveDays={recap.excelActiveDays} />
                <div className={styles.formula}>
                  <h2>Rincian rumus</h2>
                  <PayrollFormula result={result} />
                </div>
              </section>
              <section className={styles.printDetails}>
                <PayrollPrintHeader periodLabel={periodLabel} employeeName={recap.employee?.name} />
                <h2>Detail absensi</h2>
                <AttendanceDetails daily={result.daily} />
                <footer className={styles.printSignatures}>
                  <div>Leader Marketing</div>
                  <div>Staff Marketing</div>
                </footer>
              </section>
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  );
}

function PayrollPrintHeader({ periodLabel, employeeName }: { periodLabel: string; employeeName?: string }) {
  return (
    <header className={styles.printHeader}>
      <h1>Gaji Gueh</h1>
      <p>Rekap gaji dan absensi · {periodLabel}</p>
      {employeeName && <strong>{employeeName}</strong>}
    </header>
  );
}

function PayrollSummary({ result, excelActiveDays }: { result: Payroll; excelActiveDays: number | null }) {
  const minutes = (value: number) => `${number.format(value)} menit`;
  const metrics = [
    { label: "Gaji pokok", value: rupiah(result.salary) },
    { label: "Bonus", value: result.bonus ? `+ ${rupiah(result.bonus)}` : rupiah(0) },
    { label: "Kasbon", value: result.kasbon ? `− ${rupiah(result.kasbon)}` : rupiah(0) },
    { label: "Nilai 1 menit", value: rupiah(result.rate) },
    { label: "Total menit aktif", value: minutes(result.activeMinutes) },
    { label: "Hari aktif Excel", value: excelActiveDays === null ? "—" : `${number.format(excelActiveDays)} hari` },
    { label: "Hari aktif dari rekap", value: `${number.format(result.activeDays)} hari` },
    { label: "Total telat", value: minutes(result.lateMinutes), detail: `Potongan ×2 ${rupiah(result.lateDeduction)}` },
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
        <li>Potongan telat = {number.format(result.lateMinutes)} menit × tarif per menit × 2 = <strong>{rupiah(result.lateDeduction)}</strong></li>
        <li>Potongan tidak masuk = {number.format(result.absentMinutes)} menit × tarif per menit = <strong>{rupiah(result.absenceDeduction)}</strong></li>
        <li>Tambahan lembur = {number.format(result.overtimeMinutes)} menit × tarif per menit = <strong>{rupiah(result.overtimePay)}</strong></li>
        <li>Gaji akhir = {rupiah(result.salary)} − {rupiah(result.lateDeduction)} − {rupiah(result.absenceDeduction)} + {rupiah(result.overtimePay)} + {rupiah(result.bonus)} − {rupiah(result.kasbon)} = <strong>{rupiah(result.finalSalary)}</strong></li>
      </ul>
      <p>Jam masuk 08.00. Jam pulang normal 16.00 Senin–Jumat dan 15.00 Sabtu. Ambang lembur lebih dari 120 menit diperiksa dari jam pulang asli. Jika memenuhi, durasi lembur dibulatkan ke 30 menit terdekat.</p>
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
              <td>{row.status === "kerja" ? `${row.clockIn || "—"} – ${row.clockOut || "—"}${row.nextDay ? " (+1 hari)" : ""}` : attendanceStatusLabels[row.status]}
                {row.overtime > 0 && row.overtimeNote && <div className={styles.noteText}>Lembur: {row.overtimeNote}</div>}
              </td>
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
