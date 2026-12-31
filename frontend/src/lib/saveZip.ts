import { isTauri } from "@/lib/utils";

/** Save a zip: a "save as" dialog in the desktop app, a download in the browser.
 * fetchZip runs after the dialog, so cancelling downloads nothing.
 * Returns false when the user cancels. */
export async function saveZip(fetchZip: () => Promise<Blob>, filename: string): Promise<boolean> {
  if (isTauri) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({
      defaultPath: filename,
      filters: [{ name: "Zip", extensions: ["zip"] }],
    });
    if (!path) return false;
    const blob = await fetchZip();
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return true;
  }
  const url = URL.createObjectURL(await fetchZip());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
