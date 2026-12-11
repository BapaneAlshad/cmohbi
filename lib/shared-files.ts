export type FileSource = "lan" | "drive";
export type FileCategory = "all" | "image" | "video" | "audio" | "document" | "archive" | "other";
export type SharedFile = {
  id: string; name: string; folder: string; size: number; mime: string; date?: string | number;
  compressed?: boolean; compressedSize?: number; canCompress?: boolean;
};
const documentMimes: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12", ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", txt: "text/plain", csv: "text/csv",
  zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed",
};
const mediaMimes: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif",
  bmp: "image/bmp", heic: "image/heic", heif: "image/heif", tif: "image/tiff", tiff: "image/tiff",
  mp4: "video/mp4", mov: "video/quicktime", m4v: "video/mp4", webm: "video/webm", avi: "video/x-msvideo", mkv: "video/x-matroska",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
};
const extension = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";
export function sharedUploadMime(name: string, mime: string) {
  return documentMimes[extension(name)] ?? mediaMimes[extension(name)] ?? (/^(image|video|audio)\/[a-z0-9.+-]+$/i.test(mime) ? mime.toLowerCase() : "");
}
export function fileCategory(file: Pick<SharedFile, "name" | "mime">): Exclude<FileCategory, "all"> {
  const mime = sharedUploadMime(file.name, file.mime);
  if (/^(image|video|audio)\//.test(mime)) return mime.split("/")[0] as "image" | "video" | "audio";
  if (["zip", "rar", "7z"].includes(extension(file.name))) return "archive";
  return documentMimes[extension(file.name)] ? "document" : "other";
}
export function previewableFile(mime: string) {
  return /^(audio|video)\//.test(mime) || ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/bmp"].includes(mime);
}
export function sharedFolders(files: SharedFile[]) {
  const paths = new Set<string>();
  for (const file of files) {
    const parts = file.folder.split("/").filter(Boolean);
    parts.forEach((_, index) => paths.add(parts.slice(0, index + 1).join("/")));
  }
  return [...paths].sort((a, b) => a.localeCompare(b, "id"));
}
export function browseFiles(files: SharedFile[], folder: string | null, category: FileCategory, query: string) {
  const search = query.trim().toLocaleLowerCase("id");
  const acrossFolders = folder === null || Boolean(search) || category !== "all";
  const visible = files.filter((file) => (acrossFolders || file.folder === folder)
    && (category === "all" || fileCategory(file) === category)
    && (!search || `${file.name} ${file.folder}`.toLocaleLowerCase("id").includes(search)));
  const folders = acrossFolders ? [] : sharedFolders(files).filter((path) => {
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    return parent === folder;
  }).map((path) => {
    const nested = files.filter((file) => file.folder === path || file.folder.startsWith(path + "/"));
    return { path, name: path.split("/").pop()!, count: nested.length, size: nested.reduce((sum, file) => sum + file.size, 0) };
  });
  return { files: [...visible].sort((a, b) => a.name.localeCompare(b.name, "id")), folders };
}
export function fileSize(bytes: number) {
  const index = Math.min(4, Math.max(0, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024))));
  return `${(bytes / 1024 ** index).toLocaleString("id-ID", { maximumFractionDigits: index ? 1 : 0 })} ${["B", "KB", "MB", "GB", "TB"][index]}`;
}
