import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { api, assetUrl, type Artwork } from "@/lib/api";
import { useInvalidateArtworks } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";

const ids = (works: Artwork[]) => works.map((w) => w.id);
const keyOf = (works: Artwork[]) => ids(works).join();

function SimilarSet({
  works,
  onDone,
}: {
  works: Artwork[];
  /** What is left of the set to decide about. */
  onDone: (rest: Artwork[]) => void;
}) {
  const [left, setLeft] = useState<string[]>([]); // taken out by hand
  const [cover, setCover] = useState(works[0]!.id);
  const [busy, setBusy] = useState(false);
  const inside = works.filter((w) => !left.includes(w.id));
  const outside = works.filter((w) => left.includes(w.id));

  const toggle = (id: string) => {
    const next = left.includes(id) ? left.filter((x) => x !== id) : [...left, id];
    setLeft(next);
    if (next.includes(cover)) setCover(works.find((w) => !next.includes(w.id))?.id ?? cover);
  };

  const run = async (action: () => Promise<unknown>, rest: Artwork[]) => {
    setBusy(true);
    try {
      await action();
      onDone(rest);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save it");
      setBusy(false);
    }
  };

  const group = () =>
    run(async () => {
      if (outside.length) await api.notSimilar(ids(inside), ids(outside));
      await api.group(ids(inside), cover);
    }, outside);

  return (
    <li className="space-y-3 border-b border-border pb-6">
      <ul className="flex flex-wrap gap-3">
        {works.map((work) => {
          const active = !left.includes(work.id);
          return (
            <li key={work.id} className="space-y-1.5">
              <button
                type="button"
                aria-pressed={active}
                aria-label={work.original_name ?? work.id}
                title={work.original_name ?? undefined}
                onClick={() => toggle(work.id)}
                className="relative block rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img
                  src={assetUrl(work.thumb_url ?? work.file_url)}
                  alt=""
                  loading="lazy"
                  className={cn(
                    "h-40 w-auto min-w-20 max-w-72 rounded-[3px] bg-surface object-contain",
                    !active && "opacity-30",
                  )}
                />
                <span
                  aria-hidden
                  className={cn(
                    "absolute right-2 top-2 flex size-6 items-center justify-center rounded-full border-2",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-white bg-black/30",
                  )}
                >
                  {active && <Check className="size-4" strokeWidth={3} />}
                </span>
              </button>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{work.file_extension.toUpperCase()}</span>
                {active && (
                  <button
                    type="button"
                    aria-pressed={cover === work.id}
                    onClick={() => setCover(work.id)}
                    className={cn(
                      "rounded px-1.5 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      cover === work.id
                        ? "bg-primary text-primary-foreground"
                        : "hover:bg-accent hover:text-foreground",
                    )}
                  >
                    Cover
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || inside.length < 2} onClick={() => void group()}>
          Group {inside.length}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run(() => api.notSimilar(ids(works)), [])}
        >
          Different works
        </Button>
      </div>
    </li>
  );
}

/** Works that look alike, for the user to say which are versions of the same one. */
export default function SimilarPage() {
  const invalidate = useInvalidateArtworks();
  const { data, error, isFetching } = useQuery({
    queryKey: ["suggestions"],
    queryFn: api.suggestions,
    gcTime: 0,
    // The server compares some images each time it is asked.
    refetchInterval: (query) => (query.state.data?.pending ? 200 : false),
  });
  // What is left of each set already decided about, by the key of the set.
  const [decided, setDecided] = useState<Record<string, Artwork[]>>({});
  const leftOf = (set: Artwork[]): Artwork[] => {
    const rest = decided[keyOf(set)];
    return rest ? leftOf(rest) : set;
  };
  const sets =
    data && !data.pending && !isFetching
      ? data.sets.map(leftOf).filter((set) => set.length > 1)
      : null;

  const finish = (set: Artwork[], rest: Artwork[]) => {
    setDecided((old) => ({ ...old, [keyOf(set)]: rest }));
    invalidate();
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-background/85 px-4 py-3 backdrop-blur">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/">
            <ArrowLeft className="size-4" /> All works
          </Link>
        </Button>
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="max-w-prose space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">Versions of the same work</h1>
          <p className="text-sm text-muted-foreground">
            These look alike. Click a photo to leave it out, choose the cover, and group the rest.
            Nothing is deleted, and you can separate them later.
          </p>
        </div>
        {error ? (
          <p className="py-16 text-center text-sm text-destructive">
            Could not look for versions. The server may need a newer Atelier.
          </p>
        ) : !sets ? (
          <p
            role="status"
            className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"
          >
            <Loader2 className="size-4 animate-spin" /> Comparing photos
            {data?.pending ? `, ${data.pending.toLocaleString()} left` : ""}
          </p>
        ) : !sets.length ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            No more works that look alike.
          </p>
        ) : (
          <>
            <p className="text-sm tabular-nums text-muted-foreground">
              {sets.length} {sets.length === 1 ? "set" : "sets"} to look at
            </p>
            <ul className="space-y-6">
              {sets.map((works) => (
                <SimilarSet
                  key={keyOf(works)}
                  works={works}
                  onDone={(rest) => finish(works, rest)}
                />
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
