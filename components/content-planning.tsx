"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CommonProps } from "./views";
import { canManageContent, contentPlanFromRow, contentStatuses, emptyContentPlan, safeContentUrl, type ContentPlan, type ContentPlanInput } from "@/lib/content-planning";
import { workspaceCalendarEvents } from "@/lib/workspace-calendar";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/date-format";
import { Icon, PageHeading, StatusPill } from "./ui";
import { ContentPlanDialog } from "./content-plan-dialog";
import { ContentCalendar } from "./workspace-content-calendar";
import styles from "./content-planning.module.css";

export function ContentWorkspace(props: CommonProps) {
  const { data, identity } = props;
  const [mode, setMode] = useState<"calendar" | "table">("calendar");
  const [kind, setKind] = useState("all");
  const [brand, setBrand] = useState("all");
  const [campaign, setCampaign] = useState("all");
  const [pic, setPic] = useState("all");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<{ plan?: ContentPlan; initial?: ContentPlanInput; readOnly: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canWrite = canManageContent(identity);
  const ready = !props.liveMode || data.contentPlanningReady === true;
  const latestPlans = useRef(data.contentPlans ?? []); latestPlans.current = data.contentPlans ?? [];
  const campaigns = data.campaigns.filter(c => c.lifecycleStatus !== "trashed");
  const plans = (data.contentPlans ?? []).filter(p => p.campaignId == null || campaigns.some(c => String(c.id) === String(p.campaignId)));
  const matches = (plan: ContentPlan) => (brand === "all" || String(plan.brandId) === brand) && (campaign === "all" || (campaign === "none" ? plan.campaignId == null : String(plan.campaignId) === campaign)) && (pic === "all" || (pic === "none" ? plan.picId == null : String(plan.picId) === pic)) && (status === "all" || plan.status === status) && plan.title.toLocaleLowerCase().includes(query.toLocaleLowerCase());
  const rows = plans.filter(matches).sort((a,b) => (a.publishDate || "9999").localeCompare(b.publishDate || "9999") || a.publishTime.localeCompare(b.publishTime) || a.title.localeCompare(b.title, "id"));
  const events = useMemo(() => workspaceCalendarEvents(data.campaigns, data.tasks, data.influencerSchedules, data.contentPlans, data.brands), [data.campaigns, data.tasks, data.influencerSchedules, data.contentPlans, data.brands]);
  const visibleEvents = events.filter(event => {
    if (kind !== "all" && event.kind !== kind || status !== "all" && event.status !== status) return false;
    if (campaign !== "all" && (campaign === "none" ? event.campaignId != null : String(event.campaignId) !== campaign)) return false;
    const brandId = event.contentPlan?.brandId ?? data.campaigns.find(c => String(c.id) === String(event.campaignId))?.brandId;
    if (brand !== "all" && String(brandId) !== brand) return false;
    if (pic !== "all") {
      const ids = event.contentPlan ? [event.contentPlan.picId] : event.task?.assigneeIds ?? [];
      if (pic === "none" ? ids.some(id => id != null) : !ids.some(id => String(id) === pic)) return false;
    }
    return `${event.title} ${event.campaignName} ${event.brand} ${event.schedule?.influencer ?? ""}`.toLowerCase().includes(query.toLowerCase());
  });
  // Refresh only the editorial collection while this view is open, never overwrite another user's data on a timer.
  useEffect(() => {
    if (!props.liveMode || !props.supabaseClient || !props.workspaceId || !ready) return;
    let active = true, loading = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (loading || document.visibilityState === "hidden") return;
      loading = true;
      const before = new Map(latestPlans.current.map(plan => [plan.id, plan.version]));
      try {
        const result = await props.supabaseClient!.from("content_plans").select("*").eq("workspace_id", props.workspaceId!).order("updated_at", { ascending: false }).abortSignal(controller.signal);
        if (result.error) throw result.error;
        if (active) {
          const incoming = (result.data ?? []).map(contentPlanFromRow);
          props.setData(current => {
            const currentPlans = current.contentPlans ?? [];
            const currentIds = new Set(currentPlans.map(p => p.id));
            const changed = currentPlans.filter(p => before.get(p.id) !== p.version);
            const changedIds = new Set(changed.map(p => p.id));
            return { ...current, contentPlans: [...changed, ...incoming.filter(p => !changedIds.has(p.id) && (!before.has(p.id) || currentIds.has(p.id)))] };
          });
          setError("");
        }
      } catch { if (active) setError("Pembaruan otomatis gagal. Data yang terakhir dimuat tetap ditampilkan; tekan Segarkan untuk mencoba lagi."); }
      finally { loading = false; }
    };
    const timer = window.setInterval(() => { void refresh(); }, 30000);
    const focus = () => { void refresh(); };
    window.addEventListener("focus", focus);
    return () => { active = false; controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", focus); };
  }, [props.liveMode, props.supabaseClient, props.workspaceId, props.setData, ready]);
  const writable = (plan?: ContentPlan) => canWrite && ready && (!plan?.campaignId || campaigns.some(c => String(c.id) === String(plan.campaignId) && c.lifecycleStatus === "active"));
  async function refresh() { if (busy) return; setBusy(true); setError(""); try { await props.refreshData?.(); } catch (e) { setError(e instanceof Error ? e.message : "Pembaruan gagal."); } finally { setBusy(false); } }
  async function remove(plan: ContentPlan) { if (busy || !writable(plan) || !window.confirm(`Hapus konten “${plan.title}”? File asli dan tugas produksi tidak ikut dihapus.`)) return; setBusy(true); setError(""); try { await props.deleteContentPlan(plan); props.notify("Konten dihapus."); } catch (e) { setError(e instanceof Error ? e.message : "Konten gagal dihapus."); } finally { setBusy(false); } }
  function fromTask(taskId: string) {
    const task = data.tasks.find(t => String(t.id) === taskId);
    if (!task) return;
    const c = data.campaigns.find(c => String(c.id) === String(task.campaign));
    setDialog({ readOnly: !canWrite || c?.lifecycleStatus !== "active", initial: { ...emptyContentPlan(), title: task.title, brandId: c?.brandId ?? task.brandId ?? null, campaignId: task.campaign, taskId: task.id, picId: task.assigneeIds?.[0] ?? null, productionDate: task.dueDate ?? "", format: task.contentCalendarType === "reels" ? "Reels" : "Carousel" } });
  }
  return <>
    <PageHeading title="Kalender konten" description="Rencanakan produksi dan jadwal tayang seluruh brand." action={canWrite && <button className="button button-primary" disabled={!ready} onClick={() => setDialog({ readOnly: false })}><Icon name="plus" size={15} />Tambah konten</button>} />
    {!ready && <p className={styles.notice} role="status">Pengelolaan konten belum diaktifkan pada database workspace. Migrasi konten perlu diterapkan; kalender lama tetap dapat dibuka.</p>}
    <div className={styles.toolbar}><div className={styles.tabs} role="group" aria-label="Tampilan konten"><button className={mode === "calendar" ? styles.active : ""} onClick={() => setMode("calendar")} aria-pressed={mode === "calendar"}><Icon name="calendar" />Kalender</button><button className={mode === "table" ? styles.active : ""} onClick={() => setMode("table")} aria-pressed={mode === "table"}><Icon name="layers" />Tabel Official</button></div><button className="button button-soft button-sm" disabled={busy} onClick={() => { void refresh(); }}><Icon name="restore" size={13} />{busy ? "Memproses…" : "Segarkan"}</button></div>
    <div className={styles.filters}>
      <label>Cari konten<input className="modal-input" value={query} placeholder="Judul konten…" onChange={e => setQuery(e.target.value)} /></label>
      {mode === "calendar" && <label>Jenis jadwal<select className="modal-input" value={kind} onChange={e => setKind(e.target.value)}><option value="all">Semua</option><option value="official">Official</option><option value="influencer">Influencer</option></select></label>}
      <label>Brand<select className="modal-input" value={brand} onChange={e => { setBrand(e.target.value); setCampaign("all"); }}><option value="all">Semua brand</option>{data.brands.map(b => <option key={b.id} value={String(b.id)}>{b.name}</option>)}</select></label>
      <label>Campaign<select className="modal-input" value={campaign} onChange={e => setCampaign(e.target.value)}><option value="all">Semua campaign</option><option value="none">Tanpa campaign</option>{campaigns.filter(c => brand === "all" || String(c.brandId) === brand).map(c => <option key={c.id} value={String(c.id)}>{c.name}{c.lifecycleStatus === "archived" ? " (Arsip)" : ""}</option>)}</select></label>
      <label>PIC<select className="modal-input" value={pic} onChange={e => setPic(e.target.value)}><option value="all">Semua PIC</option><option value="none">Belum ditentukan</option>{data.users.filter(u => u.id != null).map(u => <option key={u.id} value={String(u.id)}>{u.name}</option>)}</select></label>
      <label>Status<select className="modal-input" value={status} onChange={e => setStatus(e.target.value)}><option value="all">Semua status</option>{(mode === "calendar" ? [...new Set([...contentStatuses, ...events.map(e => e.status)])] : contentStatuses).map(s => <option key={s}>{s}</option>)}</select></label>
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {mode === "calendar" ? <ContentCalendar {...props} events={visibleEvents} onOpenContent={plan => setDialog({ plan, readOnly: !writable(plan) })} onCompleteTask={fromTask} /> : <section className={`card ${styles.tableCard}`} aria-label="Tabel perencanaan konten Official">
      <div className="card-header"><div><h2 className="card-title">Konten Official</h2><p className="card-subtitle">{rows.length} konten · Ide tanpa jadwal tetap tersimpan di sini.</p></div></div>
      <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Headline</th><th>Status</th><th>Brand / Campaign</th><th>PIC</th><th>Produksi</th><th>Jadwal upload</th><th>Platform / Format</th><th>Pilar / Tujuan</th><th>Aksi</th></tr></thead><tbody>{rows.map(plan => <tr key={plan.id}><td><button className={styles.titleButton} onClick={() => setDialog({ plan, readOnly: !writable(plan) })}>{plan.title}</button><small>Diubah {formatDisplayDateTime(plan.updatedAt)}</small></td><td><StatusPill status={plan.status} /></td><td>{data.brands.find(b => String(b.id) === String(plan.brandId))?.name}<small>{campaigns.find(c => String(c.id) === String(plan.campaignId))?.name ?? "Tanpa campaign"}</small></td><td>{data.users.find(u => String(u.id) === String(plan.picId))?.name ?? "Belum ditentukan"}</td><td>{formatDisplayDate(plan.productionDate, { empty: "Belum ditentukan" })}</td><td>{formatDisplayDate(plan.publishDate, { empty: "Belum dijadwalkan" })}<small>{plan.publishTime && `${plan.publishTime} WIB`}</small></td><td>{plan.platforms.join(", ")}<small>{plan.format}</small></td><td>{plan.pillar || "—"}<small>{plan.goal}</small></td><td><div className={styles.actions}><button className="button button-soft button-sm" onClick={() => setDialog({ plan, readOnly: !writable(plan) })}>{writable(plan) ? "Edit" : "Detail"}</button>{writable(plan) && <button className="icon-button" disabled={busy} aria-label={`Hapus ${plan.title}`} onClick={() => { void remove(plan); }}><Icon name="trash" size={14} /></button>}{safeContentUrl(plan.details.publishedUrl) && <a className="icon-button" aria-label={`Lihat posting ${plan.title}`} href={safeContentUrl(plan.details.publishedUrl)!} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} /></a>}</div></td></tr>)}</tbody></table></div>
      {!rows.length && <div className={styles.empty}><Icon name="calendar" size={28} /><p>Belum ada konten yang sesuai filter.</p><span>Tambahkan ide terlebih dahulu; jadwal upload bisa diisi kemudian.</span></div>}
    </section>}
    {dialog && <ContentPlanDialog key={dialog.plan?.id ?? dialog.initial?.taskId ?? "new"} props={props} {...dialog} onClose={() => setDialog(null)} />}
  </>;
}
