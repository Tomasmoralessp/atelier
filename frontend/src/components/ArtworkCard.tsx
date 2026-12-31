import { useState, type MouseEvent } from "react";
import { Check, Info, Layers, Play, RotateCw } from "lucide-react";
import { assetUrl, formatDate, labelize, type Artwork } from "@/lib/api";
import { sectionOf } from "@/lib/sections";
import { learnRatio, ratioOf } from "@/lib/ratios";
import { PaletteStrip } from "@/components/ColorSwatches";

const ROW_HEIGHT = 230;

export function ArtworkCard({
  artwork,
  selected,
  selectionMode,
  showSection,
  tileRef,
  onSelect,
  onOpen,
}: {
  artwork: Artwork;
  selected: boolean;
  selectionMode: boolean;
  showSection: boolean;
  tileRef: (el: HTMLDivElement | null) => void;
  onSelect: (e: MouseEvent) => void;
  onOpen: () => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [broken, setBroken] = useState(false); // no thumbnail, and it cannot be shown either
  const [playing, setPlaying] = useState(false);
  const [ratio, setRatio] = useState(() => ratioOf(artwork.id));
  const src = assetUrl(artwork.file_url);
  const isVideo = artwork.file_type === "video";
  const hasThumb = !!artwork.thumb_url && !thumbFailed;
  const imageSrc = hasThumb ? assetUrl(artwork.thumb_url!) : src;
  const versions = artwork.group_size ?? 0;
  const name = artwork.original_name ?? labelize(artwork.image_type);

  const handleClick = (e: MouseEvent) => {
    if (selectionMode || e.shiftKey || e.metaKey || e.ctrlKey) onSelect(e);
    else onOpen();
  };

  // Width and growth both follow the ratio, so every photo in a row ends up equally tall.
  return (
    <div
      ref={tileRef}
      data-work={artwork.id}
      className="min-w-0 max-w-full"
      style={{ flexGrow: ratio * 100, flexBasis: `calc(var(--row, ${ROW_HEIGHT}px) * ${ratio})` }}
    >
      <div
        className={`flip-scene group relative rounded-[3px] ${
          selected ? "ring-[3px] ring-primary ring-offset-2 ring-offset-background" : ""
        }`}
        style={{ aspectRatio: ratio }}
      >
        <div className={`flip-inner ${flipped ? "is-flipped" : ""}`}>
          {/* Front */}
          <div className="flip-face overflow-hidden rounded-[3px] bg-surface" inert={flipped}>
            <button
              type="button"
              aria-label={selectionMode ? `Select ${name}` : `Open ${name}`}
              aria-pressed={selectionMode ? selected : undefined}
              onClick={handleClick}
              className="block size-full cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
            >
              {isVideo && !hasThumb ? (
                <video
                  src={src}
                  preload="metadata"
                  onError={() => setBroken(true)}
                  muted
                  playsInline
                  className="size-full object-cover"
                  onLoadedMetadata={(e) =>
                    setRatio(
                      learnRatio(
                        artwork.id,
                        e.currentTarget.videoWidth,
                        e.currentTarget.videoHeight,
                      ),
                    )
                  }
                  onMouseOver={(e) => void e.currentTarget.play().catch(() => {})}
                  onMouseOut={(e) => e.currentTarget.pause()}
                />
              ) : (
                <img
                  src={imageSrc}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  onLoad={(e) =>
                    setRatio(
                      learnRatio(
                        artwork.id,
                        e.currentTarget.naturalWidth,
                        e.currentTarget.naturalHeight,
                      ),
                    )
                  }
                  onError={() => (hasThumb ? setThumbFailed(true) : setBroken(true))}
                  onMouseOver={() => setPlaying(isVideo)}
                  className="size-full object-cover"
                />
              )}
              {broken && (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-surface px-3 text-center">
                  <span className="text-lg font-semibold">
                    {artwork.file_extension.toUpperCase()}
                  </span>
                  <span className="max-w-full truncate text-xs text-muted-foreground">{name}</span>
                </span>
              )}
              {playing && hasThumb && (
                <video
                  src={src}
                  autoPlay
                  muted
                  loop
                  playsInline
                  onMouseOut={() => setPlaying(false)}
                  onError={() => setPlaying(false)} // A format that does not play here.
                  className="absolute inset-0 size-full object-cover"
                />
              )}
            </button>

            <div className="pointer-events-none absolute bottom-2 left-2 flex gap-1">
              {versions > 1 && (
                <span
                  title={`${versions} versions`}
                  className="flex items-center gap-1 rounded bg-card/90 px-1.5 py-0.5 text-xs tabular-nums text-foreground"
                >
                  <Layers className="size-3.5" aria-hidden /> {versions}
                  <span className="sr-only"> versions</span>
                </span>
              )}
              {isVideo && (
                <span className="flex items-center rounded bg-card/90 px-1.5 py-0.5 text-foreground">
                  <Play className="size-3.5 fill-current" aria-hidden />
                  <span className="sr-only">Video</span>
                </span>
              )}
              {showSection && sectionOf(artwork) === "reference" && (
                <span className="rounded bg-card/90 px-1.5 py-0.5 text-xs text-foreground">
                  Reference
                </span>
              )}
              {!artwork.classified && (
                <span className="rounded bg-card/90 px-1.5 py-0.5 text-xs text-foreground">
                  In queue
                </span>
              )}
            </div>

            {selectionMode ? (
              <span
                aria-hidden
                className={`pointer-events-none absolute right-2 top-2 flex size-6 items-center justify-center rounded-full border-2 ${
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-white bg-black/30"
                }`}
              >
                {selected && <Check className="size-4" strokeWidth={3} />}
              </span>
            ) : (
              <button
                type="button"
                aria-label={`Details of ${name}`}
                title="Details"
                onClick={() => setFlipped(true)}
                className="absolute bottom-2 right-2 rounded-full bg-card/90 p-2 text-foreground opacity-0 outline-none transition-opacity focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
              >
                <Info className="size-4" />
              </button>
            )}
          </div>
          {/* Back */}
          <div
            className="flip-face flip-back cursor-pointer overflow-auto rounded-[3px] border border-border bg-card p-3"
            inert={!flipped}
            onClick={() => setFlipped(false)}
          >
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium">{labelize(artwork.image_type)}</span>
                <button
                  type="button"
                  aria-label="Back to the photo"
                  className="rounded p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCw className="size-3.5" />
                </button>
              </div>
              <dl className="space-y-1 text-muted-foreground">
                <div className="flex justify-between gap-2">
                  <dt>Subject</dt>
                  <dd className="text-foreground">{labelize(artwork.subject)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Technique</dt>
                  <dd className="text-foreground">{labelize(artwork.art_technique)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Date</dt>
                  <dd className="text-foreground">
                    {formatDate(artwork.taken_at ?? artwork.added_at)}
                  </dd>
                </div>
                {artwork.original_name && (
                  <div className="flex justify-between gap-2">
                    <dt>File</dt>
                    <dd className="truncate text-foreground" title={artwork.original_name}>
                      {artwork.original_name}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt>Status</dt>
                  <dd className="text-foreground">{artwork.reviewed ? "Reviewed" : "Pending"}</dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-1">
                {artwork.tags.map((t) => (
                  <span
                    key={t.id}
                    className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground"
                  >
                    {t.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-1 h-1">
        <PaletteStrip colors={artwork.colors} />
      </div>
    </div>
  );
}
