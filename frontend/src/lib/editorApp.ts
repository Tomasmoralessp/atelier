import { open } from "@tauri-apps/plugin-dialog";

const isMac = navigator.userAgent.includes("Mac");

/** "/Applications/Krita.app" -> "Krita". */
export function editorName(app: string | null): string {
  if (!app) return isMac ? "Preview" : "the default app";
  return (app.split(/[\\/]/).pop() ?? app).replace(/\.(app|exe)$/i, "");
}

/** Ask for an app. null when cancelled. */
export async function pickApp(title: string): Promise<string | null> {
  const chosen = await open({
    multiple: false,
    title,
    ...(isMac && {
      defaultPath: "/Applications",
      filters: [{ name: "Apps", extensions: ["app"] }],
    }),
  });
  return typeof chosen === "string" ? chosen : null;
}

export const pickEditor = () => pickApp("Choose the app to edit photos");
