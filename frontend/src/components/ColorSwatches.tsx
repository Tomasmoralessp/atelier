import type { ArtworkColor } from "@/lib/api";
import { toast } from "sonner";

const toHex = (c: ArtworkColor) =>
  `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;

/** The work's own colours, each as wide as the space it takes in the image. */
export function PaletteStrip({ colors }: { colors: ArtworkColor[] }) {
  return (
    <div aria-hidden className="flex h-1 overflow-hidden rounded-[1px]">
      {colors.map((c, i) => (
        <span key={i} style={{ backgroundColor: toHex(c), flexGrow: Math.max(c.percentage, 1) }} />
      ))}
    </div>
  );
}

export function ColorSwatches({ colors }: { colors: ArtworkColor[] }) {
  if (!colors?.length) return <p className="text-xs text-muted-foreground">No palette yet</p>;

  const copy = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      toast.success(`Copied ${hex}`);
    } catch {
      toast.error("Could not copy the color");
    }
  };

  return (
    <div className="flex h-12 overflow-hidden rounded-md border border-border">
      {colors.map((c, i) => {
        const hex = toHex(c);
        return (
          <button
            key={i}
            type="button"
            onClick={() => void copy(hex)}
            className="min-w-6 basis-0 outline-none transition-[flex-grow] duration-200 hover:grow-[60]! focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
            style={{ backgroundColor: hex, flexGrow: Math.max(c.percentage, 1) }}
            aria-label={`Copy ${hex}`}
            title={`${hex}, ${c.percentage.toFixed(0)}% of the image. Click to copy.`}
          />
        );
      })}
    </div>
  );
}
