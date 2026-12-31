import { invoke } from "@tauri-apps/api/core";
import { join, tempDir } from "@tauri-apps/api/path";
import { exists, mkdir, remove, stat, writeFile } from "@tauri-apps/plugin-fs";

import { assetUrl, type Artwork } from "@/lib/api";
import { currentConfig } from "@/lib/config";

/** Written to disk in pieces: a long video does not fit in memory. */
const PIECE = 8 * 1024 * 1024;

let last: string | null = null;

/** Copy a file of the library to this computer. onProgress: from 0 to 1. */
async function fetchCopy(work: Artwork, onProgress: (done: number) => void): Promise<string> {
  const folder = await join(await tempDir(), "atelier-edit");
  if (!(await exists(folder))) await mkdir(folder, { recursive: true });
  const path = await join(folder, `open-${work.id}.${work.file_extension}`);
  const response = await fetch(assetUrl(work.file_url), { cache: "no-store" });
  if (!response.ok || !response.body) throw new Error("Could not get the file");
  const total = Number(response.headers.get("content-length")) || 0;
  if (total && (await exists(path)) && (await stat(path)).size === total) {
    await response.body.cancel();
    return path; // Opened before.
  }
  if (last && last !== path) await remove(last).catch(() => {}); // Only one stays on the disk.
  last = path;

  let pieces: Uint8Array[] = [];
  let size = 0;
  let written = 0;
  const flush = async () => {
    const data = new Uint8Array(size);
    let at = 0;
    for (const piece of pieces) {
      data.set(piece, at);
      at += piece.length;
    }
    await writeFile(path, data, { append: written > 0 });
    written += size;
    pieces = [];
    size = 0;
    if (total) onProgress(written / total);
  };
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (value) {
      pieces.push(value);
      size += value.length;
    }
    if (size >= PIECE || (done && size)) await flush();
    if (done) break;
  }
  if (total && written !== total) throw new Error("The file did not arrive whole. Try again.");
  return path;
}

/** Open a work in another app: the one in Settings, or the computer's default for its format. */
export async function openWith(work: Artwork, onProgress: (done: number) => void) {
  const path = await fetchCopy(work, onProgress);
  await invoke("open_file", { path, app: currentConfig.openWithApp });
}
