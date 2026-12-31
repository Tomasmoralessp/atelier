import { assetUrl, type Artwork } from "@/lib/api";
import { currentConfig, writeAppFile } from "@/lib/config";
import { clearClipboardTemp, downloadToClipboardTemp } from "@/lib/clipboardTemp";

/** Downloads at once, so a big selection does not flood the server. */
const BATCH = 8;

/** Read by the MCP server (mcp/atelier_mcp.py): what was copied last. */
const COPIED_FILENAME = "copied.json";

/**
 * Desktop app: put the original files on the clipboard, to paste them in any
 * app. With MCP on, also note which works they are so Claude can fetch them.
 */
export async function copyWorks(works: Artwork[]) {
  const { writeFiles } = await import("tauri-plugin-clipboard-api");
  await clearClipboardTemp();
  const paths: string[] = [];
  for (let i = 0; i < works.length; i += BATCH) {
    paths.push(
      ...(await Promise.all(
        works
          .slice(i, i + BATCH)
          .map((w) => downloadToClipboardTemp(assetUrl(w.file_url), `${w.id}.${w.file_extension}`)),
      )),
    );
  }
  await writeFiles(paths);
  if (currentConfig.mcpEnabled) {
    await writeAppFile(COPIED_FILENAME, {
      ids: works.map((w) => w.id),
      at: new Date().toISOString(),
    });
  }
}
