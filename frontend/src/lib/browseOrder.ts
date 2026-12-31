/** The works that were on screen, in order, so the arrows follow what the user was looking at. */
const KEY = "atelier-order";

export const saveOrder = (ids: string[]) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Only a convenience: without it the arrows follow the filters.
  }
};

export function loadOrder(): string[] {
  try {
    const ids = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}
