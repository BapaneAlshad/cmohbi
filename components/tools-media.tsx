"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MediaAsset, MediaCompressionStatus, MediaStorageSource, UserIdentity } from "@/lib/types";
import { GalleryLan, GalleryLanSettings } from "./gallery-lan";
import { FileWorkspace, SharedFileExplorer } from "./shared-files";
import { previewableFile, sharedUploadMime, type SharedFile } from "@/lib/shared-files";
import { Icon, PageHeading } from "./ui";

type GalleryMode = "lan" | "drive" | "settings";
const ADMIN_PIN_KEY = "ngapaya-media-admin-pin";

type DriveConnectionState = {
  configured: boolean;
  connected: boolean;
  account: { name: string; email: string; connectedAt: string } | null;
};

type GalleryProps = {
  mode: GalleryMode;
  workspaceId?: string;
  identity?: UserIdentity;
  supabaseClient: SupabaseClient | null;
  liveMode?: boolean;
  notify: (message: string) => void;
  getAccessToken: () => Promise<string | null>;
};

function fromRow(row: Record<string, unknown>): MediaAsset {
  return {
    id: String(row.id), workspaceId: String(row.workspace_id), source: row.storage_source as MediaStorageSource,
    folderPath: String(row.folder_path || ""), fileName: String(row.file_name), mimeType: String(row.mime_type),
    byteSize: Number(row.byte_size || 0), originalLocation: String(row.original_location || ""),
    originalFileId: row.original_file_id ? String(row.original_file_id) : null,
    compressedLocation: row.compressed_location ? String(row.compressed_location) : null,
    compressedFileId: row.compressed_file_id ? String(row.compressed_file_id) : null,
    compressedByteSize: row.compressed_byte_size == null ? null : Number(row.compressed_byte_size),
    compressionStatus: (row.compression_status as MediaCompressionStatus) || "original",
    campaignId: row.campaign_id ? String(row.campaign_id) : null,
    createdBy: row.created_by ? String(row.created_by) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function normalizeBaseUrl(value: string) { return value.trim().replace(/\/+$/, ""); }

export function ToolsMediaView({ mode, ...props }: GalleryProps) {
  if (mode === "settings") return <DriveMediaView {...props} mode="settings" active layout="list" setLayout={() => {}} />;
  const isOwner = props.identity?.accessRole === "owner" || props.identity?.accessRole === "admin";
  const preferenceKey = `ngapaya-files:${props.workspaceId ?? "demo"}:${props.identity?.id ?? props.identity?.username ?? "guest"}`;
  return <FileWorkspace key={preferenceKey} preferenceKey={preferenceKey} initialSource={mode === "drive" ? "drive" : undefined}>
    {(source, layout, setLayout) => <>
      <div role="tabpanel" id="storage-panel-lan" aria-labelledby="storage-tab-lan" hidden={source !== "lan"}>
        <GalleryLan liveMode={Boolean(props.liveMode)} isOwner={isOwner} canWrite={isOwner || props.identity?.accessRole === "member"}
          notify={props.notify} active={source === "lan"} layout={layout} setLayout={setLayout} />
      </div>
      <div role="tabpanel" id="storage-panel-drive" aria-labelledby="storage-tab-drive" hidden={source !== "drive"}>
        <DriveMediaView {...props} mode="drive" active={source === "drive"} layout={layout} setLayout={setLayout} />
      </div>
    </>}
  </FileWorkspace>;
}

function DriveMediaView({ mode, workspaceId, identity, supabaseClient, liveMode, notify, getAccessToken, active, layout, setLayout }: Omit<GalleryProps, "mode"> & { mode: "drive" | "settings"; active: boolean; layout: "list" | "grid"; setLayout: (layout: "list" | "grid") => void }) {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [connection, setConnection] = useState<DriveConnectionState>({ configured: true, connected: false, account: null });
  const [pcUrl, setPcUrl] = useState("");
  const [pcPin, setPcPin] = useState("");
  const [adminPin, setAdminPin] = useState("");
  const [companionOnline, setCompanionOnline] = useState(false);
  const [companionDriveConnected, setCompanionDriveConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<MediaAsset | null>(null);
  const previewDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (preview && active) previewDialog.current?.showModal();
    if (!active && preview) { previewDialog.current?.close(); setPreview(null); }
  }, [active, preview]);
  const isSuperAdmin = identity?.accessRole === "owner" || identity?.accessRole === "admin";
  const canWrite = isSuperAdmin || identity?.accessRole === "member";
  const baseUrl = normalizeBaseUrl(pcUrl);

  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const token = await getAccessToken();
    if (!token) throw new Error("Sesi login tidak ditemukan. Silakan masuk kembali.");
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const response = await fetch(path, { ...init, headers });
    const result = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new Error(String(result.error || "Permintaan Gallery GDrive gagal."));
    return result;
  }, [getAccessToken]);

  const loadCatalog = useCallback(async () => {
    if (!liveMode || !workspaceId || !supabaseClient) { setAssets([]); return; }
    const result = await supabaseClient.from("media_assets").select("*").eq("workspace_id", workspaceId).eq("storage_source", "drive").order("created_at", { ascending: false });
    if (result.error) throw new Error(`Katalog media belum tersedia. (${result.error.message})`);
    setAssets((result.data || []).map((row) => fromRow(row as Record<string, unknown>)));
  }, [liveMode, supabaseClient, workspaceId]);

  const loadConnection = useCallback(async () => {
    if (!liveMode) { setConnection({ configured: false, connected: false, account: null }); return; }
    setConnection(await api("/api/gallery/drive/connection") as unknown as DriveConnectionState);
  }, [api, liveMode]);

  useEffect(() => {
    setAdminPin(sessionStorage.getItem(ADMIN_PIN_KEY) || "");
    let active = true;
    const load = async () => {
      setError("");
      try {
        await Promise.all([loadCatalog(), loadConnection()]);
        if (liveMode && workspaceId && supabaseClient) {
          const settings = await supabaseClient.from("workspace_media_settings").select("companion_url,companion_access_pin").eq("workspace_id", workspaceId).maybeSingle();
          if (active && settings.data) { setPcUrl(String(settings.data.companion_url || "")); setPcPin(String(settings.data.companion_access_pin || "")); }
        }
      } catch (failure) { if (active) setError(failure instanceof Error ? failure.message : "Galeri gagal dimuat."); }
    };
    void load();
    return () => { active = false; };
  }, [liveMode, loadCatalog, loadConnection, supabaseClient, workspaceId]);

  useEffect(() => {
    if (!active || !pcPin || !baseUrl) { setCompanionOnline(false); setCompanionDriveConnected(false); return; }
    let alive = true;
    const check = async () => {
      try {
        const response = await fetch(`${baseUrl}/api/drive/connection`, { headers: { "X-Oper-PIN": pcPin } });
        const value = response.ok ? await response.json() : null;
        if (alive) { setCompanionOnline(response.ok); setCompanionDriveConnected(value?.status === "connected"); }
      } catch { if (alive) { setCompanionOnline(false); setCompanionDriveConnected(false); } }
    };
    void check();
    const timer = window.setInterval(() => void check(), 10000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [active, baseUrl, pcPin]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.source !== "ngapaya-google-drive") return;
      if (event.data.ok) { notify(String(event.data.message || "Google Drive berhasil dihubungkan.")); void loadConnection(); }
      else setError(String(event.data.message || "Koneksi Google Drive gagal."));
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [loadConnection, notify]);

  const connectDrive = async (replace = false) => {
    if (!isSuperAdmin) { setError("Hanya Super Admin yang dapat menghubungkan akun Google Drive."); return; }
    if (replace && !window.confirm("Hubungkan ulang atau ganti akun Google Drive? Jika akun berbeda dipilih, katalog Drive lama akan dilepas dari workspace tanpa menghapus file di akun lama.")) return;
    const popup = window.open("about:blank", "ngapaya-google-drive", "popup,width=560,height=720");
    if (!popup) { setError("Popup diblokir browser. Izinkan popup untuk ngapaya.my.id lalu coba lagi."); return; }
    setBusy(true); setError("");
    try {
      const result = await api("/api/gallery/drive/oauth/start", { method: "POST", body: JSON.stringify({ replace }) });
      popup.location.href = String(result.url);
    } catch (failure) { popup.close(); setError(failure instanceof Error ? failure.message : "Koneksi Google Drive gagal dimulai."); }
    finally { setBusy(false); }
  };

  const disconnectDrive = async () => {
    if (!isSuperAdmin || !window.confirm("Putuskan akun Google Drive dari workspace? File tidak dihapus dari Google Drive.")) return;
    setBusy(true); setError("");
    try { await api("/api/gallery/drive/connection", { method: "DELETE" }); await loadConnection(); notify("Koneksi Google Drive diputus. File tetap aman di Google Drive."); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Koneksi gagal diputus."); }
    finally { setBusy(false); }
  };

  const saveCompanionSettings = async () => {
    const url = normalizeBaseUrl(pcUrl), pin = pcPin.trim();
    if (!isSuperAdmin) return;
    if ((url || pin) && (!url || !pin)) { setError("Isi alamat dan PIN companion, atau kosongkan keduanya."); return; }
    if (url) {
      try { const parsed = new URL(url); if (parsed.protocol !== "https:" && window.location.protocol === "https:") throw new Error(); }
      catch { setError("Alamat companion kompresi harus berupa URL HTTPS yang valid."); return; }
      if (pin.length < 6 || pin.length > 64) { setError("PIN companion harus berisi 6–64 karakter."); return; }
    }
    setBusy(true); setError("");
    try {
      if (!liveMode || !workspaceId || !supabaseClient) throw new Error("Pengaturan companion hanya tersedia pada workspace live.");
      const result = await supabaseClient.from("workspace_media_settings").upsert({ workspace_id: workspaceId, companion_url: url, companion_access_pin: pin, updated_by: identity?.id || null, updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
      if (result.error) throw result.error;
      setPcUrl(url); setPcPin(pin); notify("Pengaturan companion kompresi tersimpan.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Pengaturan companion gagal disimpan."); }
    finally { setBusy(false); }
  };

  const connectCompanionDrive = async () => {
    if (!isSuperAdmin || !pcPin || !baseUrl || !adminPin) { setError("Lengkapi alamat, PIN companion, dan PIN kompresi."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch(`${baseUrl}/api/drive/connect`, { method: "POST", headers: { "X-Oper-PIN": pcPin, "X-Oper-Admin-PIN": adminPin } });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Companion gagal memulai koneksi Drive untuk kompresi.");
      notify(result.status === "connected" ? "Companion kompresi terhubung." : "Selesaikan otorisasi Google pada PC companion.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Companion tidak dapat dijangkau."); }
    finally { setBusy(false); }
  };

  const uploadChunked = async (file: File, uploadToken: string, chunkSize: number, signal: AbortSignal, progress: (percent: number) => void) => {
    let offset = 0, fileId = "";
    while (offset < file.size) {
      const endExclusive = Math.min(offset + chunkSize, file.size);
      let result: Record<string, unknown> | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          result = await api("/api/gallery/drive/upload-chunk", { method: "POST", headers: { "X-Upload-Token": uploadToken, "Content-Type": file.type, "Content-Range": `bytes ${offset}-${endExclusive - 1}/${file.size}` }, body: file.slice(offset, endExclusive), signal });
          break;
        } catch (failure) {
          if (signal.aborted || attempt === 2) throw failure;
          await new Promise((resolve) => window.setTimeout(resolve, 800 * (attempt + 1)));
        }
      }
      if (!result) throw new Error("Upload ke Google Drive terputus.");
      if (result.status === "complete") {
        fileId = String(result.fileId || ""); offset = file.size;
      } else if (result.status === "partial") {
        const committed = String(result.range || "").match(/bytes=0-(\d+)/i)?.[1];
        offset = committed ? Number(committed) + 1 : endExclusive;
      } else {
        throw new Error("Google Drive tidak mengembalikan status upload yang dikenali.");
      }
      progress(Math.min(100, Math.round((offset / file.size) * 100)));
    }
    if (!fileId) throw new Error("Google Drive belum mengonfirmasi file hasil upload.");
    return fileId;
  };

  const uploadOne = async (file: File, folderPath: string, progress: (percent: number) => void, signal: AbortSignal) => {
    if (!canWrite || !connection.connected) throw new Error("Google Drive belum terhubung atau akun tidak diizinkan mengunggah.");
    const mimeType = sharedUploadMime(file.name, file.type);
    if (!mimeType || file.size <= 0) throw new Error("Gunakan foto, video, audio, PDF, Office, TXT/CSV, atau ZIP/RAR/7Z berisi data.");
    const normalized = new File([file], file.name, { type: mimeType, lastModified: file.lastModified });
    const session = await api("/api/gallery/drive/upload-session", { method: "POST", body: JSON.stringify({ folderPath, fileName: file.name, mimeType, byteSize: file.size }), signal });
    const fileId = await uploadChunked(normalized, String(session.uploadToken), Number(session.chunkSize || 4 * 1024 * 1024), signal, progress);
    // Once Drive confirms the bytes, finalize the catalog even if Cancel was just pressed.
    await api("/api/gallery/drive/uploads/complete", { method: "POST", body: JSON.stringify({ uploadToken: session.uploadToken, fileId }) });
    await loadCatalog();
  };

  const syncDrive = async () => {
    setBusy(true); setError("");
    try {
      const state = await api("/api/gallery/drive/connection") as unknown as DriveConnectionState;
      setConnection(state);
      if (canWrite && state.connected) {
        const result = await api("/api/gallery/drive/sync", { method: "POST" });
        notify(`${Number(result.synced || 0)} file disinkronkan dari Google Drive.`);
      }
      await loadCatalog();
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Sinkronisasi Google Drive gagal."); }
    finally { setBusy(false); }
  };

  const removeAsset = async (asset: MediaAsset) => {
    if (!canWrite || !window.confirm(`Pindahkan ${asset.fileName} ke Sampah Google Drive?`)) return;
    setBusy(true); setError("");
    try { await api(`/api/gallery/drive/assets/${encodeURIComponent(asset.id)}`, { method: "DELETE" }); setAssets((current) => current.filter((item) => item.id !== asset.id)); notify("Media dipindahkan ke Sampah Google Drive."); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Media gagal dihapus."); }
    finally { setBusy(false); }
  };

  const setCompressionStatus = async (asset: MediaAsset, status: "queued" | "compressed" | "failed", result?: { compressedId?: string; bytes?: number }) => {
    await api(`/api/gallery/drive/assets/${encodeURIComponent(asset.id)}/compression`, { method: "POST", body: JSON.stringify({ status, compressedFileId: result?.compressedId, compressedByteSize: result?.bytes }) });
    await loadCatalog();
  };

  const compress = async (asset: MediaAsset) => {
    if (!isSuperAdmin || !pcPin || !adminPin || !baseUrl || !companionDriveConnected) { setError("Kompresi opsional memerlukan companion aktif, akun Drive yang sama, dan PIN kompresi."); return; }
    setBusy(true); setError("");
    try {
      await setCompressionStatus(asset, "queued");
      const started = await fetch(`${baseUrl}/api/drive/compress/${encodeURIComponent(asset.originalFileId || "")}`, { method: "POST", headers: { "X-Oper-PIN": pcPin, "X-Oper-Admin-PIN": adminPin } });
      if (!started.ok) throw new Error("Companion gagal memulai kompresi.");
      notify("Kompresi dimulai di PC. File asli tetap tersedia.");
      for (let attempt = 0; attempt < 360; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, 5000));
        const status = await fetch(`${baseUrl}/api/drive/status/${encodeURIComponent(asset.originalFileId || "")}`, { headers: { "X-Oper-PIN": pcPin } });
        if (!status.ok) continue;
        const result = await status.json();
        if (result.status === "compressed") { await setCompressionStatus(asset, "compressed", { compressedId: String(result.compressedId), bytes: Number(result.bytes || 0) }); notify("Kompresi selesai."); return; }
        if (result.status === "failed") throw new Error(result.error || "Kompresi gagal.");
      }
      throw new Error("Kompresi masih berjalan. Periksa kembali beberapa saat lagi.");
    } catch (failure) { try { await setCompressionStatus(asset, "failed"); } catch { /* keep original */ } setError(failure instanceof Error ? failure.message : "Kompresi gagal."); }
    finally { setBusy(false); }
  };

  const getThumbnail = useCallback(async (file: SharedFile) => `/api/gallery/drive/assets/${encodeURIComponent(file.id)}/thumbnail`, []);
  useEffect(() => {
    if (!active || mode !== "drive") return;
    void Promise.all([loadCatalog(), loadConnection()]).catch((failure: Error) => setError(failure.message));
  }, [active, mode, loadCatalog, loadConnection]);

  if (mode === "settings") return <>
    <PageHeading title="Setting FILE BERSAMA" description="Atur Storage LAN, akun Google Drive, dan companion kompresi opsional." />
    <section className="tools-media-page">
      {isSuperAdmin && liveMode && <GalleryLanSettings workspaceId={workspaceId} userId={identity?.id ? String(identity.id) : undefined} client={supabaseClient} notify={notify} />}
      {!isSuperAdmin ? <div className="card tools-media-empty"><div><Icon name="lock" size={20} /></div><strong>Setting hanya untuk Super Admin</strong><span>Anggota tetap dapat memakai galeri yang sudah dihubungkan.</span></div> : <>
        <section className="card tools-media-settings">
          <div><h2><Icon name="cloud" size={16} /> Google Drive workspace</h2><p>Hubungkan satu kali. Upload seluruh tim tersimpan di folder “Ngapaya Media” pada akun ini.</p></div>
          <div className="tools-media-settings-drive">
            <div className={`tools-drive-state ${connection.connected ? "connected" : ""}`}><span className="tools-state-dot" /><span>{connection.connected ? <>Drive terhubung<small>{connection.account?.name || connection.account?.email} · {connection.account?.email}</small></> : connection.configured ? "Drive belum terhubung" : "OAuth Google belum dikonfigurasi di server"}</span></div>
            <div className="tools-media-gallery-actions"><button className="button button-primary" disabled={busy || !connection.configured} onClick={() => void connectDrive(Boolean(connection.connected))}>{connection.connected ? "Hubungkan / ganti akun" : "Hubungkan Google Drive"}</button>{connection.connected && <button className="button button-soft" disabled={busy} onClick={() => void disconnectDrive()}>Putuskan</button>}</div>
          </div>
        </section>
        <section className="card tools-media-settings">
          <div><h2><Icon name="sparkles" size={16} /> Companion kompresi (opsional)</h2><p>Gallery, upload, preview, dan download tetap berfungsi tanpa PC ini. Companion hanya diperlukan saat Super Admin menjalankan kompresi manual.</p></div>
          <div className="tools-media-settings-fields"><label>Alamat HTTPS companion<input value={pcUrl} onChange={(event) => setPcUrl(event.target.value)} placeholder="https://lan.ngapaya.my.id:8765" /></label><label>PIN akses companion<input value={pcPin} onChange={(event) => setPcPin(event.target.value)} placeholder="PIN akses PC" /></label><button className="button button-primary" disabled={busy} onClick={() => void saveCompanionSettings()}>Simpan companion</button></div>
          <div className="tools-media-settings-drive"><div className={`tools-drive-state ${companionOnline ? "connected" : ""}`}><span className="tools-state-dot" /><span>{companionOnline ? companionDriveConnected ? "Companion aktif · Drive kompresi terhubung" : "Companion aktif · Drive kompresi belum terhubung" : "Companion offline (tidak memengaruhi Gallery)"}</span></div><label>PIN kompresi Super Admin<input value={adminPin} onChange={(event) => { setAdminPin(event.target.value); sessionStorage.setItem(ADMIN_PIN_KEY, event.target.value); }} type="password" autoComplete="current-password" /></label><button className="button button-soft" disabled={busy || !baseUrl || !pcPin} onClick={() => void connectCompanionDrive()}>Hubungkan Drive untuk kompresi</button></div>
        </section>
      </>}
      {error && <div className="tools-media-note tools-media-error" role="alert"><Icon name="alert" size={15} />{error}</div>}
    </section>
  </>;

  const sharedFiles: SharedFile[] = assets.map((asset) => ({
    id: asset.id, name: asset.fileName, folder: asset.folderPath, size: asset.byteSize, mime: asset.mimeType,
    date: asset.createdAt, compressed: asset.compressionStatus === "compressed" && Boolean(asset.compressedFileId),
    canCompress: Boolean(isSuperAdmin && companionDriveConnected && /^(image|video)\//.test(asset.mimeType) && asset.compressionStatus !== "compressed" && asset.compressionStatus !== "queued"),
  }));
  const assetFor = (file: SharedFile) => assets.find((asset) => asset.id === file.id)!;
  return <>
    <SharedFileExplorer source="drive" active={active} layout={layout} setLayout={setLayout} files={sharedFiles}
      online={Boolean(liveMode && connection.connected)} status={connection.connected ? "Drive terhubung" : "Drive belum terhubung"}
      error={error || (!liveMode ? "GDRIVE tersedia saat login workspace." : !connection.connected ? "Super Admin dapat menghubungkan Google Drive melalui Tools → Setting." : "")}
      canWrite={Boolean(canWrite)} busy={busy} onRefresh={() => void syncDrive()} onUpload={uploadOne}
      onOpen={(file) => { if (previewableFile(file.mime)) setPreview(assetFor(file)); }}
      onDownload={(file, compressed) => {
        const anchor = document.createElement("a"); anchor.href = `/api/gallery/drive/assets/${encodeURIComponent(file.id)}/content?download=1${compressed ? "&version=compressed" : ""}`; anchor.click();
      }}
      onDelete={(file) => void removeAsset(assetFor(file))} onCompress={(file) => void compress(assetFor(file))} getThumbnail={getThumbnail}
    />
    {preview && <dialog ref={previewDialog} className="lan-preview" aria-label={preview.fileName} onClose={() => setPreview(null)}>
      <button type="button" className="button button-soft" onClick={() => previewDialog.current?.close()}>Tutup preview</button>
      {preview.mimeType.startsWith("video/") ? <video src={`/api/gallery/drive/assets/${encodeURIComponent(preview.id)}/content${preview.compressionStatus === "compressed" ? "?version=compressed" : ""}`} controls autoPlay />
        : preview.mimeType.startsWith("audio/") ? <audio src={`/api/gallery/drive/assets/${encodeURIComponent(preview.id)}/content`} controls autoPlay />
          : <img src={`/api/gallery/drive/assets/${encodeURIComponent(preview.id)}/content${preview.compressionStatus === "compressed" ? "?version=compressed" : ""}`} alt={preview.fileName} />}
    </dialog>}

  </>;
}
