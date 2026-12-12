"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CommonProps } from "./views";
import { contentFormats, contentGoals, contentPillars, contentPlatforms, contentStatuses, emptyContentPlan, safeContentUrl, validateContentPlan, type ContentDetails, type ContentPlan, type ContentPlanInput } from "@/lib/content-planning";
import { Icon } from "./ui";
import styles from "./content-planning.module.css";

type FileChoice = { id: string; name: string; folder: string };
export function ContentPlanDialog({ props, plan, initial, readOnly, onClose }: { props: CommonProps; plan?: ContentPlan; initial?: ContentPlanInput; readOnly: boolean; onClose: () => void }) {
  const [input, setInput] = useState<ContentPlanInput>(() => structuredClone(plan ?? initial ?? emptyContentPlan()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [files, setFiles] = useState<FileChoice[]>([]);
  const [source, setSource] = useState<"drive" | "lan">("drive");
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [fileSearch, setFileSearch] = useState("");
  const [filePicker, setFilePicker] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const { data } = props;
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close(); }, []);
  const set = <K extends keyof ContentPlanInput>(key: K, value: ContentPlanInput[K]) => setInput(current => ({ ...current, [key]: value }));
  const detail = (key: keyof ContentDetails, value: string) => setInput(current => ({ ...current, details: { ...current.details, [key]: value } }));
  const campaign = data.campaigns.find(c => String(c.id) === String(input.campaignId));
  const availableTasks = data.tasks.filter(t => t.contentCalendarType && String(t.campaign) === String(input.campaignId) && !(data.contentPlans ?? []).some(p => p.id !== plan?.id && String(p.taskId) === String(t.id)));
  useEffect(() => {
    if (!filePicker) return;
    let active = true;
    const controller = new AbortController();
    setFileLoading(true); setFileError(""); setFiles([]);
    async function load() {
      if (!props.liveMode) throw new Error("FILE BERSAMA tersedia saat terhubung ke workspace.");
      if (source === "drive") {
        if (!props.supabaseClient || !props.workspaceId) throw new Error("Sesi workspace tidak tersedia.");
        const result = await props.supabaseClient.from("media_assets").select("id,file_name,folder_path").eq("workspace_id", props.workspaceId).eq("storage_source", "drive").order("created_at", { ascending: false }).abortSignal(controller.signal);
        if (result.error) throw result.error;
        return (result.data ?? []).map(row => ({ id: String(row.id), name: String(row.file_name), folder: String(row.folder_path) }));
      }
      const permitResponse = await fetch("/api/gallery/lan/permit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ purpose: "access" }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) });
      const permit = await permitResponse.json();
      if (!permitResponse.ok) throw new Error(permit.error || "Storage LAN belum siap.");
      const response = await fetch(permit.url + "/files", { headers: { Authorization: `Bearer ${permit.token}` }, redirect: "error", cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "File LAN gagal dimuat.");
      return (result.files ?? []).map((f: {id:string;name:string;folder:string}) => ({ id: f.id, name: f.name, folder: f.folder }));
    }
    void load().then(list => { if (active) setFiles(list); }).catch(failure => { if (active) setFileError(failure instanceof Error ? failure.message : "File gagal dimuat."); }).finally(() => { if (active) setFileLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [filePicker, source, props.liveMode, props.supabaseClient, props.workspaceId]);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (pending.current || readOnly) return;
    pending.current = true; setBusy(true); setError("");
    try { await props.saveContentPlan(validateContentPlan(input, data), plan); props.notify("Konten berhasil disimpan."); onClose(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Konten gagal disimpan."); }
    finally { pending.current = false; setBusy(false); }
  };
  async function openLanFile() {
    const target = window.open("about:blank", "_blank");
    if (!target) { setError("Izinkan tab baru untuk membuka file LAN."); return; }
    target.opener = null;
    setError("");
    try {
      const response = await fetch("/api/gallery/lan/permit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ purpose: "access" }), signal: AbortSignal.timeout(10000) });
      const permit = await response.json();
      if (!response.ok || !safeContentUrl(permit.url)) throw new Error(permit.error || "Storage LAN belum siap.");
      const ticketResponse = await fetch(`${permit.url}/files/${encodeURIComponent(input.details.lanFileId)}/ticket`, { method: "POST", headers: { Authorization: `Bearer ${permit.token}` }, redirect: "error", signal: AbortSignal.timeout(12000) });
      const ticket = await ticketResponse.json();
      if (!ticketResponse.ok || typeof ticket.path !== "string" || !ticket.path.startsWith("/")) throw new Error(ticket.error || "File LAN tidak tersedia.");
      target.location.replace(permit.url + ticket.path);
    } catch (failure) { target.close(); setError(failure instanceof Error ? failure.message : "Storage LAN tidak terjangkau."); }
  }
  function field(label: string, key: keyof ContentDetails, multiline = false) {
    return <label className={styles.field}>{label}{multiline ? <textarea className="modal-input" rows={key === "script" ? 9 : 3} maxLength={20000} value={input.details[key]} onChange={e => detail(key, e.target.value)} /> : <input className="modal-input" maxLength={key.endsWith("Url") ? 2000 : 20000} type={key.endsWith("Url") ? "url" : "text"} value={input.details[key]} onChange={e => detail(key, e.target.value)} />}</label>;
  }
  return <dialog ref={dialog} className={`modal ${styles.dialog}`} aria-labelledby="content-plan-title" onCancel={e => { e.preventDefault(); if (!pending.current) onClose(); }}>
    <form onSubmit={submit}>
      <div className="modal-head"><div><h2 id="content-plan-title">{readOnly ? "Detail konten" : plan ? "Edit konten" : "Tambah konten"}</h2><p>Brief produksi dan jadwal tayang Official.</p></div><button type="button" className="icon-button" disabled={busy} aria-label="Tutup detail konten" onClick={onClose}><Icon name="close" /></button></div>
      <fieldset className={styles.formFields} disabled={busy || readOnly}>
        <label className={styles.field}>Judul / Headline *<input className="modal-input" autoFocus={!readOnly} required maxLength={200} value={input.title} onChange={e => set("title", e.target.value)} /></label>
        <div className={styles.columns}>
          <label className={styles.field}>Campaign<select className="modal-input" aria-label="Campaign" value={String(input.campaignId ?? "")} onChange={e => { const c = data.campaigns.find(c => String(c.id) === e.target.value); setInput(current => ({ ...current, campaignId: c?.id ?? null, brandId: c?.brandId ?? current.brandId, taskId: null })); }}><option value="">Tanpa campaign</option>{data.campaigns.filter(c => c.lifecycleStatus === "active" || c.id === input.campaignId).map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}</select></label>
          <label className={styles.field}>Brand *<select className="modal-input" aria-label="Brand" required disabled={!!campaign || readOnly} value={String(input.brandId ?? "")} onChange={e => set("brandId", e.target.value || null)}><option value="">Pilih brand</option>{data.brands.map(b => <option key={b.id} value={String(b.id)}>{b.name}</option>)}</select>{campaign && <small>Mengikuti brand campaign.</small>}</label>
          <label className={styles.field}>PIC<select className="modal-input" aria-label="PIC" value={String(input.picId ?? "")} onChange={e => set("picId", e.target.value || null)}><option value="">Belum ditentukan</option>{data.users.filter(u => u.id != null && u.status === "Aktif").map(u => <option key={u.id} value={String(u.id)}>{u.name}</option>)}</select></label>
          <label className={styles.field}>Status produksi<select className="modal-input" aria-label="Status produksi" value={input.status} onChange={e => set("status", e.target.value as ContentPlanInput["status"])}>{contentStatuses.map(s => <option key={s}>{s}</option>)}</select></label>
          <label className={styles.field}>Tanggal produksi<input className="modal-input" type="date" value={input.productionDate} onChange={e => set("productionDate", e.target.value)} /></label>
          <label className={styles.field}>Jadwal upload<input className="modal-input" type="date" aria-label="Jadwal upload" value={input.publishDate} onChange={e => setInput(current => ({ ...current, publishDate: e.target.value, publishTime: e.target.value ? current.publishTime : "" }))} /></label>
          <label className={styles.field}>Jam upload (WIB)<input className="modal-input" type="time" step={60} value={input.publishTime} onChange={e => set("publishTime", e.target.value)} /></label>
          <label className={styles.field}>Format<select className="modal-input" value={input.format} onChange={e => set("format", e.target.value as ContentPlanInput["format"])}>{contentFormats.map(f => <option key={f}>{f}</option>)}</select></label>
        </div>
        <fieldset className={styles.platforms}><legend>Platform *</legend>{contentPlatforms.map(platform => <label key={platform}><input type="checkbox" checked={input.platforms.includes(platform)} onChange={e => set("platforms", e.target.checked ? [...input.platforms, platform] : input.platforms.filter(p => p !== platform))} />{platform}</label>)}</fieldset>
        <p className={styles.note}>Tanggal dan jam ini berlaku untuk semua platform terpilih. Buat entri terpisah bila jadwalnya berbeda. Pencatatan jadwal tidak mengunggah konten otomatis.</p>
        <div className={styles.columns}>
          <label className={styles.field}>Pilar konten<input className="modal-input" list="content-pillar-options" maxLength={100} value={input.pillar} onChange={e => set("pillar", e.target.value)} /><datalist id="content-pillar-options">{contentPillars.map(p => <option key={p} value={p} />)}</datalist></label>
          <label className={styles.field}>Tujuan utama<select className="modal-input" value={input.goal} onChange={e => set("goal", e.target.value as ContentPlanInput["goal"])}>{contentGoals.map(g => <option key={g}>{g}</option>)}</select></label>
        </div>
        {input.campaignId != null && <label className={styles.field}>Hubungkan tugas produksi (opsional)<select className="modal-input" aria-label="Hubungkan tugas produksi" value={String(input.taskId ?? "")} onChange={e => set("taskId", e.target.value || null)}><option value="">Tanpa tugas</option>{availableTasks.map(t => <option key={t.id} value={String(t.id)}>{t.title} · {t.dueDate || "Tanpa deadline"}</option>)}</select><small>Deadline tugas tetap terpisah dari jadwal upload.</small></label>}
        {field("Script / Hook, isi, dan CTA", "script", true)}
        {field("Caption", "caption", true)}
        <div className={styles.columns}>{field("Referensi", "referenceUrl")}{field("CTA", "cta")}{field("Tempat produksi", "location")}{field("Talent", "talent")}{field("Properti", "props")}{field("Produk / menu", "product")}{field("Outlet", "outlet")}{field("Target audiens / momen konsumsi", "audience")}</div>
        {field("Detail promo / harga / periode / syarat", "promoTerms", true)}
        <div className={styles.columns}>{field("Link file final (opsional)", "finalUrl")}{field("Link posting setelah tayang", "publishedUrl")}</div>
        <section className={styles.fileSection}><strong>File dari FILE BERSAMA</strong><p>{input.details.assetId ? `GDRIVE · ${input.details.fileName || "File terhubung"}` : input.details.lanFileId ? `LOKAL · ${input.details.fileName}` : "Belum ada file dipilih."}</p><div className={styles.actions}><button type="button" className="button button-soft button-sm" onClick={() => setFilePicker(v => !v)}><Icon name="paperclip" size={13} />Pilih file</button>{(input.details.assetId || input.details.lanFileId) && <button type="button" className="button button-ghost button-sm" onClick={() => setInput(current => ({ ...current, details: { ...current.details, assetId: "", lanFileId: "", fileName: "" } }))}>Lepas file</button>}</div>
          {filePicker && <><div className={styles.actions}><select className="modal-input" aria-label="Sumber file konten" value={source} onChange={e => setSource(e.target.value as typeof source)}><option value="drive">GDRIVE</option><option value="lan">LOKAL</option></select><input className="modal-input" aria-label="Cari file konten" placeholder="Cari file…" value={fileSearch} onChange={e => setFileSearch(e.target.value)} /></div>{fileLoading ? <p role="status">Memuat file…</p> : fileError ? <p role="alert">{fileError}</p> : <div className={styles.fileList}>{files.filter(f => `${f.folder}/${f.name}`.toLowerCase().includes(fileSearch.toLowerCase())).map(f => <button type="button" key={f.id} onClick={() => { setInput(current => ({ ...current, details: { ...current.details, assetId: source === "drive" ? f.id : "", lanFileId: source === "lan" ? f.id : "", fileName: `${f.folder ? f.folder + "/" : ""}${f.name}` } })); setFilePicker(false); }}><Icon name="paperclip" size={12} />{f.folder ? f.folder + "/" : ""}{f.name}</button>)}{!files.length && <p>Belum ada file pada sumber ini.</p>}</div>}</>}
        </section>
        {field("Target / hasil pengukuran (opsional)", "metric", true)}
      </fieldset>
      <div className={styles.actions}>
        {([['Referensi',input.details.referenceUrl],['File final',input.details.finalUrl],['Posting',input.details.publishedUrl]] as const).map(([label,url]) => safeContentUrl(url) && <a key={label} className="button button-soft button-sm" href={safeContentUrl(url)!} target="_blank" rel="noopener noreferrer"><Icon name="external" size={12} />{label}</a>)}
        {input.details.assetId && <a className="button button-soft button-sm" href={`/api/gallery/drive/assets/${encodeURIComponent(input.details.assetId)}/content`} target="_blank" rel="noopener noreferrer"><Icon name="paperclip" size={12} />Buka file GDrive</a>}
        {input.details.lanFileId && <button type="button" className="button button-soft button-sm" onClick={() => { void openLanFile(); }}><Icon name="paperclip" size={12} />Buka file LOKAL</button>}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={`modal-footer ${styles.actions}`}><button className="button button-soft" type="button" disabled={busy} onClick={onClose}>{readOnly ? "Tutup" : "Batal"}</button>{!readOnly && <button className="button button-primary" disabled={busy} type="submit">{busy ? "Menyimpan…" : "Simpan konten"}</button>}</div>
    </form>
  </dialog>;
}
