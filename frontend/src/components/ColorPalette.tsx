import { useEffect, useRef } from "react";
import { Check, Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";

/** Paints on the board: where their centre is (in the 248 x 196 drawing) and how they are turned. */
const PAINTS: [name: string, hex: string, x: number, y: number, turn: number][] = [
  // Around the edge, the hues in order.
  ["Yellow", "#f3c623", 34, 116, 10],
  ["Orange", "#ee7b22", 31, 82, 70],
  ["Red", "#d2322d", 48, 51, 130],
  ["Pink", "#e0659c", 78, 31, 20],
  ["Violet", "#7445b8", 112, 22, 200],
  ["Blue", "#2a63c4", 147, 23, 90],
  ["Light blue", "#8fbdec", 180, 34, 300],
  ["Teal", "#1f9a94", 207, 56, 40],
  ["Green", "#4f9d45", 219, 88, 160],
  ["Light green", "#a9cf7f", 212, 121, 250],
  // Inside, earths and neutrals.
  ["White", "#ffffff", 72, 92, 0],
  ["Cream", "#eee0c8", 88, 63, 110],
  ["Tan", "#c99a72", 121, 54, 220],
  ["Brown", "#6b4226", 154, 58, 320],
  ["Gray", "#8a8a8a", 178, 82, 60],
  ["Black", "#111111", 178, 114, 180],
];
const WIDTH = 248;
const HEIGHT = 196;
const DROP = 31;

/** "#c86a4a" -> "200,106,74", as the server takes them. */
const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");

const isDark = (rgb: string) => {
  const [r = 0, g = 0, b = 0] = rgb.split(",").map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b < 150;
};

const KNOWN = new Set(PAINTS.map(([, hex]) => toRgb(hex)));

const at = (x: number, y: number, size: number) => ({
  left: `${((x - size / 2) / WIDTH) * 100}%`,
  top: `${((y - size / 2) / HEIGHT) * 100}%`,
  width: `${(size / WIDTH) * 100}%`,
});

/** A painter's palette: click a paint to choose or drop it. */
export function ColorPalette({
  chosen,
  onChange,
}: {
  chosen: string[];
  onChange: (next: string[]) => void;
}) {
  // The system picker sends a color for every move: they all replace the same one.
  const custom = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const toggle = (rgb: string) =>
    onChange(chosen.includes(rgb) ? chosen.filter((c) => c !== rgb) : [...chosen, rgb]);

  const pick = (hex: string) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const rgb = toRgb(hex);
      const rest = chosen.filter((c) => c !== custom.current && c !== rgb);
      custom.current = rgb;
      onChange([...rest, rgb]);
    }, 250);
  };

  const others = chosen.filter((c) => !KNOWN.has(c));

  return (
    <div className="space-y-2.5">
      <div
        role="group"
        aria-label="Colors"
        className="relative w-full"
        style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          aria-hidden
          className="absolute inset-0 size-full overflow-visible"
        >
          {/* The board, with the notch for the fingers and the hole for the thumb. */}
          <path
            fillRule="evenodd"
            className="fill-[oklch(0.8_0.06_72)] stroke-[oklch(0.62_0.07_65)] dark:fill-[oklch(0.56_0.06_65)] dark:stroke-[oklch(0.42_0.05_62)]"
            strokeWidth="1.5"
            d="M126 3C194 1 245 40 245 94c0 40-27 66-58 67-20 1-25-9-41-5-17 5-13 27-38 34C60 201 3 160 3 100 3 46 60 5 126 3ZM88 137c-12-3-24 3-26 13s6 18 18 20 23-3 25-13-5-17-17-20Z"
          />
        </svg>
        {PAINTS.map(([name, hex, x, y, turn]) => {
          const rgb = toRgb(hex);
          const active = chosen.includes(rgb);
          return (
            <button
              key={hex}
              type="button"
              aria-pressed={active}
              aria-label={name}
              title={name}
              onClick={() => toggle(rgb)}
              style={at(x, y, DROP)}
              className={cn(
                "group absolute grid aspect-square place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-foreground",
                isDark(rgb) ? "text-white" : "text-black",
              )}
            >
              <span
                className={cn(
                  "absolute inset-0.5 transition-transform duration-150 group-hover:scale-110 motion-reduce:transition-none",
                  active && "scale-115 group-hover:scale-115",
                )}
                style={{
                  backgroundColor: hex,
                  borderRadius: "58% 42% 47% 53% / 46% 55% 45% 54%",
                  rotate: `${turn}deg`,
                  // Thick paint: light on one side, whatever way the drop is turned.
                  boxShadow: `inset ${2 * Math.sin((turn * Math.PI) / 180)}px ${2 * Math.cos((turn * Math.PI) / 180)}px 2px rgb(255 255 255 / 0.35), 0 0 0 0.5px rgb(0 0 0 / 0.25)`,
                }}
              />
              {active && <Check className="relative size-4" strokeWidth={3} />}
            </button>
          );
        })}
        <label
          title="Another color"
          style={at(131, 101, 38)}
          className="absolute grid aspect-square cursor-pointer place-items-center rounded-full border-2 border-dashed border-black/45 text-black/75 focus-within:ring-2 focus-within:ring-foreground hover:border-black/75"
        >
          <Plus className="size-4" />
          <input
            type="color"
            aria-label="Another color"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            defaultValue="#c86a4a"
            onClick={() => (custom.current = null)}
            onChange={(e) => pick(e.target.value)}
          />
        </label>
      </div>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {others.map((rgb) => (
            <button
              key={rgb}
              type="button"
              onClick={() => toggle(rgb)}
              aria-label="Remove this color"
              className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pl-0.5 pr-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="size-5 rounded-full" style={{ backgroundColor: `rgb(${rgb})` }} />
              <X className="size-3 opacity-50" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
