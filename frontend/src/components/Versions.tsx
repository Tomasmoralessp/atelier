import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { api, assetUrl, type Artwork } from "@/lib/api";
import { loadOrder, saveOrder } from "@/lib/browseOrder";
import { useInvalidateArtworks } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** Under the photo: all the versions, to go from one to another. */
export function VersionStrip({ versions, current }: { versions: Artwork[]; current: string }) {
  const navigate = useNavigate();
  return (
    <ul aria-label="Versions" className="flex max-w-full gap-2 overflow-x-auto p-1">
      {versions.map((work) => {
        const isCover = work.id === work.group_id;
        return (
          <li key={work.id} className="min-w-18 shrink-0">
            <button
              type="button"
              aria-current={work.id === current}
              title={work.original_name ?? undefined}
              // Replace: going back leads to the grid, not through every version.
              onClick={() => navigate(`/artwork/${work.id}`, { replace: true })}
              className="block rounded-[3px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={assetUrl(work.thumb_url ?? work.file_url)}
                alt=""
                className={cn(
                  "h-18 w-auto max-w-40 rounded-[3px] object-cover",
                  work.id === current && "ring-2 ring-primary ring-offset-2 ring-offset-surface",
                )}
              />
              <span className="mt-1.5 block text-xs text-muted-foreground">
                {work.file_extension.toUpperCase()}
                {isCover && <span className="text-foreground"> Cover</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function VersionActions({ artwork, versions }: { artwork: Artwork; versions: Artwork[] }) {
  const invalidate = useInvalidateArtworks();
  const [busy, setBusy] = useState(false);
  const isCover = artwork.id === artwork.group_id;

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change the group");
    } finally {
      setBusy(false);
      invalidate();
    }
  };

  const makeCover = () =>
    run(async () => {
      await api.group(
        versions.map((v) => v.id),
        artwork.id,
      );
      saveOrder(loadOrder().map((id) => (id === artwork.group_id ? artwork.id : id)));
    }, "It is the cover now");

  return (
    <div className="space-y-2">
      <h3 className="font-sans text-sm font-medium">
        Version {versions.findIndex((v) => v.id === artwork.id) + 1} of {versions.length}
      </h3>
      <div className="flex gap-2 [&>button]:flex-1">
        <Button variant="outline" size="sm" disabled={busy || isCover} onClick={makeCover}>
          {isCover ? "Is the cover" : "Use as cover"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => run(() => api.separate([artwork.id]), "Separated from the group")}
        >
          Separate
        </Button>
      </div>
    </div>
  );
}
