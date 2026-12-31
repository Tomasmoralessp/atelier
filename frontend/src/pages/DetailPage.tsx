import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { assetUrl, formatDate, labelize, type ArtworkFilters } from "@/lib/api";
import { loadOrder, saveOrder } from "@/lib/browseOrder";
import { collapse } from "@/lib/groups";
import {
  useArtwork,
  useArtworks,
  useDeleteArtworks,
  useMoveTo,
  useVersions,
} from "@/lib/queries";
import { sectionOf } from "@/lib/sections";
import { loadFilters } from "@/lib/filterStore";
import { copyWorks } from "@/lib/copyWorks";
import { isTauri } from "@/lib/utils";
import { ColorSwatches } from "@/components/ColorSwatches";
import { EditPhoto } from "@/components/EditPhoto";
import { ReviewPanel } from "@/components/ReviewPanel";
import { VersionActions, VersionStrip } from "@/components/Versions";
import { VideoPlayer } from "@/components/VideoPlayer";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export default function DetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<ArtworkFilters>({});
  useEffect(() => setFilters(loadFilters()), []);

  const { data: artwork, isLoading, error } = useArtwork(id!);
  const { data: siblings = [] } = useArtworks(filters);
  const deleteArtworks = useDeleteArtworks();

  const seen = loadOrder();
  const { data: versions = [] } = useVersions(artwork);
  const grouped = (artwork?.group_size ?? 0) > 1 ? versions : [];
  // In the grid a group is one card: any of its versions holds that place.
  const place = (list: string[]) =>
    list.includes(id!) ? list.indexOf(id!) : list.findIndex((x) => grouped.some((v) => v.id === x));
  const order = place(seen) >= 0 ? seen : collapse(siblings).map((a) => a.id);
  const index = place(order);
  const prev = index > 0 ? order[index - 1] : undefined;
  const next = index >= 0 ? order[index + 1] : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest(
          "input, textarea, [role=dialog], [role=listbox], [role=alertdialog]",
        )
      )
        return;
      if (e.key === "ArrowLeft" && prev) navigate(`/artwork/${prev}`);
      if (e.key === "ArrowRight" && next) navigate(`/artwork/${next}`);
      if (e.key === "Escape") navigate("/");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, navigate]);

  const { mutate: move, isPending: moving } = useMoveTo();

  const handleCopy = async () => {
    if (!artwork) return;
    try {
      await copyWorks([artwork]);
      toast.success("Copied to clipboard");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not copy file");
    }
  };

  const handleDelete = async () => {
    if (!artwork) return;
    try {
      await deleteArtworks.mutateAsync([artwork.id]);
      const other = grouped.find((v) => v.id !== artwork.id);
      saveOrder(
        other
          ? order.map((x) => (x === artwork.id ? other.id : x))
          : order.filter((x) => x !== artwork.id),
      );
      toast.success(other ? "Version deleted" : "Artwork deleted");
      // Go on reviewing instead of back to the start.
      const following = other?.id ?? next ?? prev;
      navigate(following ? `/artwork/${following}` : "/", { replace: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete artwork");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/">
            <ArrowLeft className="size-4" /> All works
          </Link>
        </Button>
        <div className="flex items-center gap-1">
          {index >= 0 && (
            <span className="px-2 text-sm tabular-nums text-muted-foreground">
              {(index + 1).toLocaleString()} of {order.length.toLocaleString()}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            disabled={!prev}
            aria-label="Previous artwork"
            onClick={() => prev && navigate(`/artwork/${prev}`)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={!next}
            aria-label="Next artwork"
            onClick={() => next && navigate(`/artwork/${next}`)}
          >
            <ChevronRight className="size-4" />
          </Button>
          <ThemeToggle />
        </div>
      </header>

      {isLoading && (
        <div className="flex flex-1 items-center justify-center text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      )}
      {error && (
        <p className="flex-1 py-24 text-center text-sm text-destructive">
          Could not load this artwork.
        </p>
      )}

      {artwork && (
        <div className="flex flex-1 flex-col lg:flex-row">
          <section className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 bg-surface p-4 lg:p-8">
            {artwork.file_type === "video" ? (
              <VideoPlayer key={artwork.id} artwork={artwork} />
            ) : (
              <img
                src={assetUrl(artwork.file_url)}
                alt={labelize(artwork.image_type)}
                className={`${grouped.length ? "max-h-[calc(100vh-16rem)]" : "max-h-[calc(100vh-8rem)]"} max-w-full rounded-[3px] object-contain`}
              />
            )}
            {grouped.length > 1 && <VersionStrip versions={grouped} current={artwork.id} />}
          </section>

          <aside className="w-full shrink-0 space-y-6 border-t border-border px-6 py-8 lg:h-[calc(100vh-57px)] lg:w-88 lg:overflow-y-auto lg:border-l lg:border-t-0">
            <div className="space-y-1">
              <h2 className="text-xl">{labelize(artwork.image_type)}</h2>
              <p className="text-sm text-muted-foreground">
                {formatDate(artwork.taken_at ?? artwork.added_at)}
                {artwork.reviewed ? ", reviewed" : ", pending review"}
              </p>
              {artwork.original_name && (
                <p
                  className="truncate text-sm text-muted-foreground"
                  title={artwork.original_name}
                >
                  {artwork.original_name}
                </p>
              )}
            </div>

            <div className="space-y-2">
              {isTauri && artwork.file_type === "image" && (
                <EditPhoto key={artwork.id} artwork={artwork} />
              )}
              <div className="flex gap-2 [&>button]:flex-1">
                {isTauri && (
                  <Button variant="outline" size="sm" onClick={handleCopy}>
                    <Copy className="size-4" /> Copy
                  </Button>
                )}
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm" className="text-destructive">
                      <Trash2 className="size-4" /> Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {grouped.length > 1 ? "Delete this version?" : "Delete this artwork?"}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently remove the file and its data. This cannot be undone.
                        {grouped.length > 1 &&
                          ` Only this one: the other ${grouped.length - 1} in the group stay.`}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>

            {grouped.length > 1 && <VersionActions artwork={artwork} versions={grouped} />}

            <div className="space-y-2">
              <h3 className="font-sans text-sm font-medium">Whose work is it?</h3>
              <div className="flex rounded-lg bg-secondary p-0.5">
                {(["own", "reference"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    disabled={moving}
                    aria-pressed={sectionOf(artwork) === key}
                    onClick={() =>
                      move(
                        { target: key, works: [artwork] },
                        { onError: (e) => toast.error(e.message) },
                      )
                    }
                    className={`flex-1 rounded-md px-2 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                      sectionOf(artwork) === key
                        ? "bg-background font-medium shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {key === "own" ? "My work" : "Reference"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-sans text-sm font-medium">Palette</h3>
              <ColorSwatches colors={artwork.colors} />
            </div>

            <div className="space-y-3 border-t border-border pt-5">
              <h3 className="font-sans text-sm font-medium">Labels</h3>
              <ReviewPanel artwork={artwork} />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
