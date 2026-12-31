import { useEffect, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { currentConfig, readAppFile } from "@/lib/config";
import { isTauri } from "@/lib/utils";

/** Works the MCP server asked to show (mcp/atelier_mcp.py writes the file). */
export interface ClaudeView {
  at: string;
  title: string;
  ids: string[];
  /** Start with everything selected, e.g. to review before deleting. */
  select: boolean;
}

interface Message {
  /** Changes on every message, also when Claude only edited tags or labels. */
  at: string;
  view: ClaudeView | null;
}

const FILENAME = "from-claude.json";
const POLL_MS = 1000;
/** A view asked for before the app was opened still counts if it is this recent. */
const FRESH_MS = 10 * 60_000;

let view: ClaudeView | null = null;
const listeners = new Set<() => void>();

function setView(next: ClaudeView | null) {
  view = next;
  listeners.forEach((notify) => notify());
}

export const clearClaudeView = () => setView(null);

export function useClaudeView() {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => view,
  );
}

let lastMessage = "";
let lastView = "";

/** Mounted once: follows the file, refreshes the library and opens the grid. */
export function ClaudeListener() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isTauri) return;
    const timer = setInterval(async () => {
      if (!currentConfig.mcpEnabled) return;
      const message = await readAppFile<Message>(FILENAME);
      if (!message?.at || message.at === lastMessage) return;
      const first = !lastMessage;
      lastMessage = message.at;
      if (!first || Date.now() - Date.parse(message.at) < FRESH_MS) {
        void queryClient.invalidateQueries();
      }
      const next = message.view;
      if (!next || next.at === lastView) return;
      lastView = next.at;
      if (Date.now() - Date.parse(next.at) > FRESH_MS) return;
      setView(next);
      navigate("/");
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [navigate, queryClient]);

  return null;
}
