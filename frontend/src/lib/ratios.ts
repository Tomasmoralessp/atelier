/** Width / height of each photo, learned the first time it loads, so the rows do not jump again. */
const KEY = "atelier-ratios";
const MIN = 0.5;
const MAX = 2.6; // Beyond these a photo would be a sliver or fill a whole row: it is cropped.

let ratios: Record<string, number> | null = null;
let timer: number | undefined;

function all() {
  if (!ratios) {
    try {
      ratios = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
    } catch {
      ratios = {};
    }
  }
  return ratios;
}

export const ratioOf = (id: string) => all()[id] ?? 1;

export function learnRatio(id: string, width: number, height: number) {
  if (!width || !height) return ratioOf(id);
  const ratio = Math.round(Math.min(MAX, Math.max(MIN, width / height)) * 100) / 100;
  if (all()[id] !== ratio) {
    all()[id] = ratio;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(ratios));
      } catch {
        // Only a convenience: they are learned again next time.
      }
    }, 500);
  }
  return ratio;
}
