import test from "node:test";
import assert from "node:assert/strict";
import { browseFiles, fileCategory, sharedFolders, sharedUploadMime, previewableFile, type SharedFile } from "../lib/shared-files.ts";
const files: SharedFile[] = [
  { id: "a", name: "brief.pdf", folder: "", mime: "application/pdf", size: 10 },
  { id: "b", name: "video.mp4", folder: "Campaign/Opening", mime: "video/mp4", size: 20 },
  { id: "c", name: "poster.jpg", folder: "Campaign", mime: "image/jpeg", size: 30 },
  { id: "d", name: "archive.zip", folder: "Campaign2", mime: "application/zip", size: 40 },
];
test("shared browsing groups nested folders without including similarly named neighbors", () => {
  assert.deepEqual(sharedFolders(files), ["Campaign", "Campaign/Opening", "Campaign2"]);
  const root = browseFiles(files, "", "all", "");
  assert.deepEqual(root.files.map((file) => file.id), ["a"]);
  assert.deepEqual(root.folders.map((folder) => [folder.path, folder.count, folder.size]), [["Campaign", 2, 50], ["Campaign2", 1, 40]]);
  assert.deepEqual(browseFiles(files, "Campaign", "all", "").files.map((file) => file.id), ["c"]);
  assert.deepEqual(browseFiles(files, "Campaign", "all", "").folders.map((folder) => folder.path), ["Campaign/Opening"]);
  assert.equal(files[0].id, "a");
});
test("search and category filters find files across folders in the selected source catalog", () => {
  assert.deepEqual(browseFiles(files, "", "all", "OPENING").files.map((file) => file.id), ["b"]);
  assert.deepEqual(browseFiles(files, "", "archive", "").files.map((file) => file.id), ["d"]);
  assert.equal(browseFiles(files, null, "all", "").files.length, 4);
  assert.equal(browseFiles([], null, "all", "").files.length, 0);
});
test("common document and archive MIME fallbacks work without enabling active document previews", () => {
  assert.equal(sharedUploadMime("BRIEF.PDF", "application/octet-stream"), "application/pdf");
  assert.equal(sharedUploadMime("data.xlsx", ""), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(sharedUploadMime("assets.7z", ""), "application/x-7z-compressed");
  assert.equal(sharedUploadMime("iphone.MOV", ""), "video/quicktime");
  assert.equal(sharedUploadMime("photo.HEIC", "application/octet-stream"), "image/heic");
  assert.equal(sharedUploadMime("script.html", "text/html"), "");
  assert.equal(previewableFile("application/pdf"), false);
  assert.equal(previewableFile("image/svg+xml"), false);
  assert.equal(previewableFile("video/mp4"), true);
  assert.equal(fileCategory({ name: "data.csv", mime: "application/octet-stream" }), "document");
});
