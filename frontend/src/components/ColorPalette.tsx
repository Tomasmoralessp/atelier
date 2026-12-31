import { useEffect, useRef } from "react";
import { Check, Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";

/** Paints on the board, and where their centre is (in the 248 x 184 drawing). */
const PAINTS: [name: string, hex: string, x: number, y: number][] = [
  // Around the edge, the hues in order.
  ["Yellow", "#f0c419", 35, 115],
  ["Orange", "#ea7a1f", 26, 82],
  ["Red", "#cf2e2a", 43, 52],
  ["Pink", "#e3759f", 72, 34],
  ["Violet", "#6f48b0", 106, 25],
  ["Blue", "#2659b8", 141, 25],
  ["Light blue", "#86b7e6", 175, 33],
  ["Teal", "#1c9189", 204, 51],
  ["Green", "#4a9440", 221, 81],
  ["Light green", "#a8cc74", 214, 114],
  // Inside, neutrals and earths, from light to dark.
  ["White", "#ffffff", 65, 90],
  ["Cream", "#ecdcc0", 81, 67],
  ["Tan", "#c4946b", 109, 59],
  ["Brown", "#69412a", 139, 59],
  ["Gray", "#878787", 167, 67],
  ["Black", "#141414", 183, 90],
];
const WIDTH = 248;
const HEIGHT = 184;
const DAB = 32;

/** Four dabs of paint (32 x 32, centre at 0,0): the same one repeated would look like a button. */
const DABS = [
  "M-11.5-5.5C-9-12-1-14 5.500-12.200 11.500-10.500 14-5 13 1.500 12.200 7.500 7.500 12.500 1 13-6 13.500-12.500 9.500-13.300 3-13.700 0-12.700-2.500-11.500-5.500Z",
  "M-7-11.800C-1-14.200 6.500-13.200 10.500-8.500 14.200-4 13.500 3 10 7.800 6.500 12.600 0 14-6 12-11.500 10.200-14 4.500-13-1.500-12.300-6-10.800-10.200-7-11.800Z",
  "M-3.500-13C3-14 9.500-11.500 12.200-6 14.500-1 12.800 5 9 9.200 5 13.500-2 13.700-7.200 11-12.500 8.200-14 1.500-12.200-4-10.800-8.500-8-12.200-3.500-13Z",
  "M-9.500-9.800C-5-14 3-13.800 8-10.800 13-7.800 14.200-1.500 12.200 4 10 10 4 13.500-2 13 -8.500 12.400-13 8-13.200 1.500-13.300-3-12.500-7-9.500-9.800Z",
];

/** "#c86a4a" -> "200,106,74", as the server takes them. */
const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");

const isDark = (rgb: string) => {
  const [r = 0, g = 0, b = 0] = rgb.split(",").map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b < 150;
};

const KNOWN = new Set(PAINTS.map(([, hex]) => toRgb(hex)));

const at = (x: number, y: number) => ({
  left: `${((x - DAB / 2) / WIDTH) * 100}%`,
  top: `${((y - DAB / 2) / HEIGHT) * 100}%`,
  width: `${(DAB / WIDTH) * 100}%`,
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
          {/* Gray, as painters use to judge a color. The hole for the thumb shows what is behind. */}
          <path
            fillRule="evenodd"
            className="fill-card stroke-border dark:fill-secondary"
            strokeWidth="1"
            d="M124 2C193 2 246 38 246 88 246 125 219 145 190 145 172 145 163 141 153 147 141 154 146 171 128 178 104 187 2 168 2 88 2 38 55 2 124 2ZM87 128C74 124 61 130 59 141 57 152 67 161 80 162 93 163 103 156 104 146 105 137 98 131 87 128Z"
          />
          {PAINTS.map(([name, hex, x, y], i) => (
            <path
              key={name}
              d={DABS[i % DABS.length]}
              transform={`translate(${x} ${y}) rotate(${i * 47}) scale(0.9)`}
              fill={hex}
              className="stroke-foreground/20 dark:stroke-foreground/35"
              strokeWidth="0.9"
            />
          ))}
        </svg>
        {PAINTS.map(([name, hex, x, y]) => {
          const rgb = toRgb(hex);
          const active = chosen.includes(rgb);
          return (
            <button
              key={name}
              type="button"
              aria-pressed={active}
              aria-label={name}
              title={name}
              onClick={() => toggle(rgb)}
              style={at(x, y)}
              className={cn(
                "absolute grid aspect-square place-items-center rounded-full outline-none ring-foreground hover:ring-1 focus-visible:ring-2",
                active && "ring-2 hover:ring-2",
                isDark(rgb) ? "text-white" : "text-black",
              )}
            >
              {active && <Check className="size-4" strokeWidth={3} />}
            </button>
          );
        })}
        <label
          title="Another color"
          style={at(124, 101)}
          className="absolute grid aspect-square cursor-pointer place-items-center rounded-full bg-background text-foreground ring-foreground hover:ring-1 has-focus-visible:ring-2"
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
