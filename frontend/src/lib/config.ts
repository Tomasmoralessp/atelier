import { readTextFile, writeTextFile, exists, mkdir } from "@tauri-apps/plugin-fs";
import { appConfigDir, join } from "@tauri-apps/api/path";

const CONFIG_FILENAME = "atelier-config.json";

export type AppMode = "local" | "remote";

export interface AppConfig {
  /** local: the app runs its own backend; remote: it talks to a server (e.g. a NAS). */
  mode: AppMode;
  /** Library folder in local mode; null means the platform default. */
  dataDir: string | null;
  /** Server URL in remote mode. */
  apiBase: string;
  /** Last folder used for backups. */
  backupDir: string | null;
  /** Let Claude use this library through the MCP server. */
  mcpEnabled: boolean;
  /** App that "Edit photo" opens; null means the default (Preview on a Mac). */
  editorApp: string | null;
  /** App for files Atelier cannot show; null means the computer's default for each. */
  openWithApp: string | null;
}

export const DEFAULT_CONFIG: AppConfig = {
  mode: "local",
  dataDir: null,
  apiBase: "",
  backupDir: null,
  mcpEnabled: true,
  editorApp: null,
  openWithApp: null,
};

/** The config the app is currently running with (set once at startup). */
export let currentConfig: AppConfig = DEFAULT_CONFIG;

async function appFilePath(filename: string): Promise<string> {
  const dir = await appConfigDir();
  await mkdir(dir, { recursive: true });
  return join(dir, filename);
}

/** Write a small JSON file next to the config (the MCP server reads them). */
export async function writeAppFile(filename: string, data: unknown): Promise<void> {
  await writeTextFile(await appFilePath(filename), JSON.stringify(data, null, 2));
}

/** null when the file is missing or half written. */
export async function readAppFile<T>(filename: string): Promise<T | null> {
  try {
    return JSON.parse(await readTextFile(await join(await appConfigDir(), filename))) as T;
  } catch {
    return null;
  }
}

export async function loadConfig(): Promise<AppConfig> {
  const path = await appFilePath(CONFIG_FILENAME);
  let stored: Partial<AppConfig> = {};
  if (await exists(path)) {
    try {
      stored = JSON.parse(await readTextFile(path));
    } catch {
      stored = {};
    }
  }
  // Configs written before local mode existed only had apiBase pointing at a
  // backend the user had to start by hand; they become local mode.
  const mode: AppMode = stored.mode === "remote" ? "remote" : "local";
  currentConfig = { ...DEFAULT_CONFIG, ...stored, mode };
  return currentConfig;
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await writeAppFile(CONFIG_FILENAME, config);
  currentConfig = config;
}
