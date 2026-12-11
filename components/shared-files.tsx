"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Archive, AudioLines, Check, ChevronRight, Cloud, Download, File as FileIcon, FileText, Folder, Grid2X2, HardDrive, Image as ImageIcon, List, Plus, RefreshCw, Search, Trash2, Upload, Video, X } from "lucide-react";
import { browseFiles, fileCategory, fileSize, previewableFile, sharedFolders, type FileCategory, type FileSource, type SharedFile } from "@/lib/shared-files";
import { PageHeading } from "./ui";
import styles from "./shared-files.module.css";

export type UploadFile = (file: File, folder: string, progress: (percent: number) => void, signal: AbortSignal) => Promise<void>;
type Transfer = { id: string; file: File; source: FileSource; folder: string; percent: number; status: "queued" | "uploading" | "done" | "failed" | "cancelled"; error?: string; upload: UploadFile; controller?: AbortController };
const Transfers = createContext<{ enqueue: (source: FileSource, files: File[], folder: string, upload: UploadFile) => void } | null>(null);
export function useFileTransfers() {
  const value = useContext(Transfers);
  if (!value) throw new Error("File transfers require FileWorkspace");
  return value;
}

export function FileWorkspace({ preferenceKey, initialSource, children }: {
  preferenceKey: string; initialSource?: FileSource; children: (source: FileSource, layout: "list" | "grid", setLayout: (value: "list" | "grid") => void) => ReactNode;
}) {
  const [source, setSource] = useState<FileSource>(initialSource ?? "lan");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [jobs, setJobs] = useState<Transfer[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const queue = useRef<Transfer[]>([]);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preferenceKey) ?? "{}");
      if (!initialSource && (saved.source === "lan" || saved.source === "drive")) setSource(saved.source);
      if (saved.layout === "grid") setLayout("grid");
    } catch { /* Browser preferences are optional. */ }
  }, [initialSource, preferenceKey]);
  useEffect(() => {
    mounted.current = true;
    const leave = (event: BeforeUnloadEvent) => {
      if (queue.current.some((job) => ["queued", "uploading"].includes(job.status))) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", leave);
    return () => { mounted.current = false; queue.current.forEach((job) => job.controller?.abort()); window.removeEventListener("beforeunload", leave); };
  }, []);
  const preference = useCallback((nextSource: FileSource, nextLayout: "list" | "grid") => {
    setSource(nextSource); setLayout(nextLayout);
    try { localStorage.setItem(preferenceKey, JSON.stringify({ source: nextSource, layout: nextLayout })); } catch { /* Optional. */ }
  }, [preferenceKey]);
  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      let job: Transfer | undefined;
      while (mounted.current && (job = queue.current.find((entry) => entry.status === "queued"))) {
        const current = job;
        current.status = "uploading"; current.percent = 0; current.error = undefined;
        current.controller = new AbortController(); setJobs([...queue.current]);
        try {
          await current.upload(current.file, current.folder, (percent) => {
            current.percent = Math.min(99, Math.max(0, Math.round(percent)));
            if (mounted.current) setJobs([...queue.current]);
          }, current.controller.signal);
          current.status = "done"; current.percent = 100;
        } catch (error) {
          current.status = current.controller.signal.aborted ? "cancelled" : "failed";
          current.error = error instanceof Error ? error.message : "Unggahan gagal.";
        } finally {
          current.controller = undefined;
          if (mounted.current) setJobs([...queue.current]);
        }
      }
    } finally { running.current = false; }
  }, []);
  const enqueue = useCallback((target: FileSource, files: File[], folder: string, upload: UploadFile) => {
    queue.current.push(...files.map((file): Transfer => ({ id: crypto.randomUUID(), file, folder, source: target, percent: 0, status: "queued", upload })));
    setJobs([...queue.current]); setCollapsed(false); void pump();
  }, [pump]);
  const pending = jobs.filter((job) => ["queued", "uploading"].includes(job.status)).length;
  const transferContext = useMemo(() => ({ enqueue }), [enqueue]);
  const content = useMemo(() => children(source, layout, (value) => preference(source, value)), [children, source, layout, preference]);
  return <Transfers.Provider value={transferContext}>
    <div className={styles.workspace}>
      <PageHeading title="FILE BERSAMA" description="Satu tempat untuk file tim, di kantor maupun di Google Drive." />
      <div className={styles.tabs} role="tablist" aria-label="Penyimpanan file">
        {(["lan", "drive"] as const).map((value) => <button key={value} id={`storage-tab-${value}`} type="button" role="tab" aria-selected={source === value}
          tabIndex={source === value ? 0 : -1} aria-controls={`storage-panel-${value}`} onClick={() => preference(value, layout)}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const target = event.key === "Home" ? "lan" : event.key === "End" ? "drive" : source === "lan" ? "drive" : "lan";
            preference(target, layout); document.getElementById(`storage-tab-${target}`)?.focus();
          }}>
          {value === "lan" ? <HardDrive size={17} /> : <Cloud size={17} />}{value === "lan" ? "LOKAL" : "GDRIVE"}
        </button>)}
      </div>
      {content}
    </div>
    {jobs.length > 0 && <aside className={styles.transfers} aria-label="Antrean unggahan">
      <header><button type="button" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}><Upload size={16} />{pending ? `Mengunggah ${pending} file` : jobs.some((job) => job.status === "failed") ? "Ada unggahan gagal" : jobs.every((job) => job.status === "done") ? "Unggahan selesai" : "Antrean unggahan"}</button>
        {!pending && <button type="button" aria-label="Tutup antrean unggahan" onClick={() => { queue.current = []; setJobs([]); }}><X size={16} /></button>}</header>
      {!collapsed && <ul>{jobs.map((job) => <li key={job.id}>
        <div className={styles.transferTitle}><strong title={job.file.name}>{job.file.name}</strong><small>{job.source === "lan" ? "LOKAL" : "GDRIVE"} · {job.folder || "Tanpa folder"}</small></div>
        <div className={styles.transferAction}>
          {job.status === "done" ? <Check size={16} aria-label="Selesai" /> : job.status === "uploading" ? <span>{job.percent}%</span> : <span>{({ queued: "Menunggu", failed: "Gagal", cancelled: "Dibatalkan" } as Record<string, string>)[job.status]}</span>}
          {["queued", "uploading"].includes(job.status) && <button type="button" aria-label={`Batalkan ${job.file.name}`} onClick={() => { if (job.controller) job.controller.abort(); else job.status = "cancelled"; setJobs([...queue.current]); }}><X size={14} /></button>}
          {["failed", "cancelled"].includes(job.status) && <button type="button" onClick={() => { job.status = "queued"; setJobs([...queue.current]); void pump(); }}>Coba lagi</button>}
        </div>
        {job.status === "uploading" && <progress aria-label={`Progres ${job.file.name}`} max={100} value={job.percent} />}
        {job.status === "failed" && <p role="alert">{job.error}</p>}
      </li>)}</ul>}
    </aside>}
  </Transfers.Provider>;
}

const categories = [
  { id: "all", label: "Semua", icon: Folder }, { id: "image", label: "Gambar", icon: ImageIcon },
  { id: "video", label: "Video", icon: Video }, { id: "audio", label: "Audio", icon: AudioLines },
  { id: "document", label: "Dokumen", icon: FileText }, { id: "archive", label: "Arsip", icon: Archive }, { id: "other", label: "Lainnya", icon: FileIcon },
] as const;
function FileGlyph({ file }: { file: SharedFile }) {
  const Glyph = categories.find((entry) => entry.id === fileCategory(file))!.icon;
  return <span className={styles.fileGlyph} data-kind={fileCategory(file)}><Glyph size={21} /></span>;
}

export function SharedFileExplorer({ source, active, layout, setLayout, files, online, status, error, canWrite, controls, onRefresh, onUpload, onOpen, onDownload, onDelete, onCompress, getThumbnail, busy = false }: {
  source: FileSource; active: boolean; layout: "list" | "grid"; setLayout: (layout: "list" | "grid") => void;
  files: SharedFile[]; online: boolean; status: string; error?: string; canWrite: boolean; controls?: ReactNode; busy?: boolean;
  onRefresh: () => void; onUpload: UploadFile; onOpen: (file: SharedFile) => void;
  onDownload: (file: SharedFile, compressed?: boolean) => void; onDelete: (file: SharedFile) => void;
  onCompress?: (file: SharedFile) => void; getThumbnail: (file: SharedFile) => Promise<string | null>;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FileCategory>("all");
  const [folder, setFolder] = useState<string | null>("");
  const [uploadFolder, setUploadFolder] = useState("");
  const [newFolder, setNewFolder] = useState("");
  const [modalError, setModalError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const { enqueue } = useFileTransfers();
  const folders = sharedFolders(files);
  const visible = browseFiles(files, folder, category, query);
  useEffect(() => { if (!active) dialog.current?.close(); }, [active]);
  function navigate(path: string | null) { setFolder(path); setQuery(""); setCategory("all"); }
  function addFiles(selected: File[]) {
    const target = uploadFolder === "__new__" ? newFolder.trim().replace(/^[/\\]+|[/\\]+$/g, "") : uploadFolder;
    if (uploadFolder === "__new__" && !target) { setModalError("Isi nama folder baru."); return; }
    if (selected.some((file) => file.size > 50 * 1024 ** 3)) { setModalError("Ukuran maksimal 50 GB per file."); return; }
    if (!selected.length) return;
    enqueue(source, selected, target, onUpload); dialog.current?.close();
    if (input.current) input.current.value = "";
  }
  function actions(file: SharedFile) {
    return <div className={styles.fileActions}>
      {previewableFile(file.mime) && <button type="button" disabled={!online || busy} onClick={() => onOpen(file)}>Preview</button>}
      <button type="button" disabled={!online || busy} aria-label={`Unduh ${file.name}`} onClick={() => onDownload(file)}><Download size={14} /><span>Unduh</span></button>
      {file.compressed && <button type="button" disabled={!online || busy} onClick={() => onDownload(file, true)}>Ringan</button>}
      {canWrite && onCompress && file.canCompress && <button type="button" disabled={!online || busy} onClick={() => onCompress(file)}>Kompres</button>}
      {canWrite && <button type="button" className={styles.delete} disabled={!online || busy} aria-label={`Hapus ${file.name}`} onClick={() => onDelete(file)}><Trash2 size={14} /></button>}
    </div>;
  }
  return <section className={styles.explorer} aria-label={`File ${source === "lan" ? "lokal" : "Google Drive"}`}>
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama file atau folder…" aria-label={`Cari file ${source}`} /></label>
      <span className={styles.connection} data-online={online}><i />{status}</span>
      <div className={styles.toolbarActions}>
        {controls}
        <button type="button" className="button button-soft button-sm" disabled={busy} onClick={onRefresh} aria-label="Segarkan file"><RefreshCw size={15} /></button>
        {canWrite && <button type="button" className={`button ${styles.addButton}`} disabled={!online} onClick={() => {
          setUploadFolder(folder ?? ""); setNewFolder(""); setModalError(""); dialog.current?.showModal();
        }}><Plus size={16} />Tambah file</button>}
      </div>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.categories} aria-label="Jenis file">
      {categories.map(({ id, label, icon: Glyph }) => <button type="button" key={id} data-kind={id} aria-pressed={category === id}
        onClick={() => setCategory(id)}><span><Glyph size={22} /></span><strong>{label}</strong><small>{id === "all" ? files.length : files.filter((file) => fileCategory(file) === id).length} file</small></button>)}
    </div>
    <div className={styles.contentHeader}>
      <nav className={styles.breadcrumbs} aria-label="Folder file"><button type="button" onClick={() => navigate("")}>File saya</button>
        {folder === null ? <><ChevronRight size={13} /><span>Semua file</span></> : folder.split("/").filter(Boolean).map((part, index, parts) => <span key={index}><ChevronRight size={13} /><button type="button" onClick={() => navigate(parts.slice(0, index + 1).join("/"))}>{part}</button></span>)}
      </nav>
      <div className={styles.viewActions}><button type="button" onClick={() => navigate(null)}>Semua file</button>
        <button type="button" aria-label="Tampilan daftar" aria-pressed={layout === "list"} onClick={() => setLayout("list")}><List size={18} /></button>
        <button type="button" aria-label="Tampilan grid" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}><Grid2X2 size={18} /></button>
      </div>
    </div>
    {layout === "list" ? <div className={styles.tableScroll}><table className={styles.table}>
      <thead><tr><th>Nama</th><th>Jenis / isi</th><th title={source === "lan" ? "Terakhir diubah" : "Ditambahkan ke Drive"}>{source === "lan" ? "Diubah" : "Ditambahkan"}</th><th>Ukuran</th><th>Aksi</th></tr></thead>
      <tbody>
        {visible.folders.map((entry) => <tr key={entry.path}><td><button type="button" className={styles.fileName} onClick={() => navigate(entry.path)}><span className={styles.folderGlyph}><Folder size={24} fill="currentColor" /></span><strong>{entry.name}</strong></button></td><td>{entry.count} file</td><td>—</td><td>{fileSize(entry.size)}</td><td><button type="button" className={styles.openFolder} onClick={() => navigate(entry.path)}>Buka <ChevronRight size={14} /></button></td></tr>)}
        {visible.files.map((file) => <tr key={file.id}><td><button type="button" className={styles.fileName} disabled={!online || busy} onClick={() => previewableFile(file.mime) ? onOpen(file) : onDownload(file)}><FileGlyph file={file} /><span><strong>{file.name}</strong>{(query || category !== "all" || folder === null) && <small>{file.folder || "Tanpa folder"}</small>}</span></button></td>
          <td>{categories.find((entry) => entry.id === fileCategory(file))?.label}</td><td>{formatFileDate(file.date)}</td><td>{fileSize(file.size)}</td><td>{actions(file)}</td></tr>)}
      </tbody>
    </table></div> : <div className={styles.grid}>
      {visible.folders.map((entry) => <button type="button" key={entry.path} className={styles.folderCard} onClick={() => navigate(entry.path)}><Folder size={42} fill="currentColor" /><strong>{entry.name}</strong><small>{entry.count} file · {fileSize(entry.size)}</small></button>)}
      {visible.files.map((file) => <article key={file.id} className={styles.fileCard}>
        <FileCover file={file} getThumbnail={getThumbnail} disabled={!online || busy} onOpen={() => previewableFile(file.mime) ? onOpen(file) : onDownload(file)} />
        <div><strong title={file.name}>{file.name}</strong><small>{file.folder || "Tanpa folder"} · {fileSize(file.size)}</small>{actions(file)}</div>
      </article>)}
    </div>}
    {!visible.files.length && !visible.folders.length && <div className={styles.empty}><Folder size={36} /><strong>{query ? "File tidak ditemukan" : "Belum ada file di sini"}</strong><p>{online ? "Pilih folder lain atau tambahkan file baru." : "Daftar file tersedia setelah penyimpanan tersambung."}</p></div>}
    <dialog ref={dialog} className={styles.uploadDialog} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }} aria-labelledby={`upload-title-${source}`}>
      <header><div><h2 id={`upload-title-${source}`}>Tambah file</h2><p>Tujuan {source === "lan" ? "LOKAL · PC kantor" : "GDRIVE · Google Drive workspace"}</p></div><button type="button" aria-label="Tutup tambah file" onClick={() => dialog.current?.close()}><X size={19} /></button></header>
      <label>Folder tujuan<select value={uploadFolder} onChange={(event) => setUploadFolder(event.target.value)}><option value="">Tanpa folder</option>{folders.map((path) => <option key={path}>{path}</option>)}<option value="__new__">+ Folder baru</option></select></label>
      {uploadFolder === "__new__" && <label>Nama folder baru<input value={newFolder} maxLength={1000} placeholder="Contoh: Campaign/Footage" onChange={(event) => setNewFolder(event.target.value)} /></label>}
      <div className={styles.dropzone} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addFiles(Array.from(event.dataTransfer.files)); }}><Upload size={28} /><strong>Tarik file ke sini</strong><span>Foto, video, audio, dokumen, dan arsip · maks. 50 GB/file</span><button type="button" className="button button-primary" onClick={() => input.current?.click()}>Pilih file</button><input ref={input} type="file" hidden multiple onChange={(event) => addFiles(Array.from(event.target.files ?? []))} /></div>
      {modalError && <p className={styles.error} role="alert">{modalError}</p>}
    </dialog>
  </section>;
}

function formatFileDate(value: SharedFile["date"]) {
  if (!value) return "—";
  const date = new Date(typeof value === "number" ? value * 1000 : value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
}
function FileCover({ file, getThumbnail, disabled, onOpen }: { file: SharedFile; getThumbnail: (file: SharedFile) => Promise<string | null>; disabled: boolean; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!button.current || !/^(image|video)\//.test(file.mime)) return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { observer.disconnect(); void getThumbnail(file).then((value) => { if (active) setUrl(value); }).catch(() => {}); } });
    observer.observe(button.current);
    return () => { active = false; observer.disconnect(); };
  }, [file.id, file.mime, getThumbnail]);
  return <button ref={button} type="button" className={styles.cover} disabled={disabled} aria-label={`Buka ${file.name}`} onClick={onOpen}>
    {url ? <img src={url} alt="" loading="lazy" onError={() => setUrl(null)} /> : <FileGlyph file={file} />}
  </button>;
}
