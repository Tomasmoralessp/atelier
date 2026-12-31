import { invoke } from "@tauri-apps/api/core";
import { join, tempDir } from "@tauri-apps/api/path";
import { exists, mkdir, readFile, remove, stat, writeFile } from "@tauri-apps/plugin-fs";

import { api, assetUrl, type Artwork } from "@/lib/api";
import { currentConfig } from "@/lib/config";
import { download } from "@/lib/download";

/** A copy of a photo, open in the computer's image editor. */
export interface Edit {
  path: string;
  size: number;
  saved: number;
}

async function stamp(path: string) {
  const info = await stat(path);
  return { size: info.size, saved: info.mtime?.getTime() ?? 0 };
}

export const openInEditor = (path: string) =>
  invoke("open_in_editor", { path, app: currentConfig.editorApp });

export async function startEdit(work: Artwork): Promise<Edit> {
  const folder = await join(await tempDir(), "atelier-edit");
  if (!(await exists(folder))) await mkdir(folder, { recursive: true });
  const bytes = await download(assetUrl(work.file_url));
  const path = await join(folder, `${work.id}.${work.file_extension}`);
  await writeFile(path, bytes);
  const edit = { path, ...(await stamp(path)) };
  await openInEditor(path);
  return edit;
}

/** Has the editor saved the copy? */
export async function wasSaved(edit: Edit): Promise<boolean> {
  const now = await stamp(edit.path);
  return now.size > 0 && (now.saved !== edit.saved || now.size !== edit.size);
}

export async function discardEdit(edit: Edit) {
  if (await exists(edit.path)) await remove(edit.path);
}

/** sRGB (0-255) to CIELAB (D65), as the server stores colours. */
export function toLab(rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
  }) as [number, number, number];
  const [x, y, z] = [
    (0.412453 * r + 0.35758 * g + 0.180423 * b) / 0.95047,
    0.212671 * r + 0.71516 * g + 0.072169 * b,
    (0.019334 * r + 0.119193 * g + 0.950227 * b) / 1.08883,
  ].map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)) as [number, number, number];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/**
 * Put the edited copy in the original's place, with the same labels, tags,
 * date and folder. The original goes only once the new one is in the library.
 */
export async function replaceWithEdit(work: Artwork, edit: Edit): Promise<string> {
  const bytes = (await readFile(edit.path)) as Uint8Array<ArrayBuffer>;
  const id = await invoke<string>("edited_file_id", { path: edit.path });
  if (id === work.id) throw new Error("The photo has not changed");
  await api.ingest(new File([bytes], `${id}.${work.file_extension}`), {
    id,
    file_type: work.file_type,
    file_extension: work.file_extension,
    image_type: work.image_type,
    subject: work.subject,
    art_technique: work.art_technique,
    taken_at: work.taken_at,
    original_name: work.original_name,
    source_folder: work.source_folder,
    colors: work.colors.map(({ r, g, b, percentage }) => ({
      rgb: [r, g, b],
      lab: toLab([r, g, b]),
      percentage,
    })),
  });
  const copy = await api.updateArtwork(id, {
    tag_ids: work.tags.map((t) => t.id),
    reviewed: work.reviewed,
  });
  if (copy.id !== id) throw new Error("The edited photo was not saved");
  await api.deleteArtworks([work.id]);
  await discardEdit(edit).catch(() => {});
  return id;
}
