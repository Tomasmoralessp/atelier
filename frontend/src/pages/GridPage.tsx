import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, Copy, Download, Layers, Loader2, Palette, Trash2 } from "lucide-react";
import { TagsMenuItem, SettingsMenuItem } from "@/components/HeaderMenuItems";
import { CheckSquare, X, SlidersHorizontal, Tags, MoreVertical } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";

import { api, type ArtworkFilters } from "@/lib/api";
import { currentConfig, saveConfig } from "@/lib/config";
import {
  useArtworks,
  useDeleteArtworks,
  useInvalidateArtworks,
  useQueue,
  useTags,
} from "@/lib/queries";
import { loadFilters, saveFilters } from "@/lib/filterStore";
import { clearClaudeView, useClaudeView } from "@/lib/claudeView";
import { copyWorks } from "@/lib/copyWorks";
import { collapse, filesIn, groupKey, withVersions } from "@/lib/groups";
import { saveZip } from "@/lib/saveZip";
import {
  isSectionTag,
  loadSection,
  moveTo,
  saveSection,
  sectionOf,
  SECTIONS,
  type Section,
} from "@/lib/sections";
import { isTauri } from "@/lib/utils";

import { ArtworkCard } from "@/components/ArtworkCard";
import { SettingsDialog } from "@/components/SettingsDialog";
import { useSelectionContainer } from "@air/react-drag-to-select";
import { saveOrder } from "@/lib/browseOrder";
import { FilterPanel } from "@/components/FilterPanel";
import { TagManager } from "@/components/TagManager";
import { ThemeToggle } from "@/components/ThemeToggle";
import { UploadZone } from "@/components/UploadZone";
import { Button } from "@/components/ui/button";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

const PAGE_SIZE = 120;
const ALL: ArtworkFilters = {};

async function backToServer() {
  await saveConfig({ ...currentConfig, mode: "remote" });
  window.location.reload();
}

function LoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && onVisible(),
      { rootMargin: "800px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisible]);
  return <div ref={ref} className="h-px" />;
}

function QueueBadge() {
  const pending = useQueue();
  if (!pending) return null;
  return (
    <span
      title="Waiting to be classified. Any Atelier app open in server mode works through the queue."
      className="flex shrink-0 items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground"
    >
      <Loader2 className="size-3 animate-spin" />
      {pending} in queue
    </span>
  );
}

export default function GridPage() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<ArtworkFilters>({});
  const claudeView = useClaudeView();
  const [selected, setSelected] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [lastIndex, setLastIndex] = useState<number | null>(null);
  const { data: artworks, isLoading, error } = useArtworks(claudeView ? ALL : filters);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const { data: tags = [] } = useTags();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateArtworks();
  const deleteArtworks = useDeleteArtworks();
  const [section, setSection] = useState<Section>(loadSection);
  const [applying, setApplying] = useState(false);
  const localInsteadOfServer =
    isTauri &&
    currentConfig.mode === "local" &&
    !!currentConfig.apiBase &&
    !Object.values(filters).some((v) => v !== undefined);
  const [zipping, setZipping] = useState(false);
  // Render the grid in pages: thousands of cards at once make scrolling slow.
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const showMore = () => setVisibleCount((n) => n + PAGE_SIZE);

  useEffect(() => setFilters(loadFilters()), []);
  useEffect(() => saveFilters(filters), [filters]);

  const items = useMemo(() => {
    if (!artworks) return [];
    if (!claudeView) {
      return collapse(
        section === "all" ? artworks : artworks.filter((a) => sectionOf(a) === section),
      );
    }
    const byId = new Map(artworks.map((a) => [a.id, a]));
    return claudeView.ids.flatMap((id) => byId.get(id) ?? []);
  }, [artworks, claudeView, section]);

  const counts = useMemo(() => {
    // A group counts once, as it is one card.
    const seen = { all: new Set(), own: new Set(), reference: new Set(), unsorted: new Set() };
    artworks?.forEach((a) => {
      seen.all.add(groupKey(a));
      seen[sectionOf(a)].add(groupKey(a));
    });
    return {
      all: seen.all.size,
      own: seen.own.size,
      reference: seen.reference.size,
      unsorted: seen.unsorted.size,
    };
  }, [artworks]);

  // A new view from Claude starts from its own selection.
  const [shownView, setShownView] = useState<string | null>(null);
  if ((claudeView?.at ?? null) !== shownView) {
    setShownView(claudeView?.at ?? null);
    setSelected(claudeView?.select ? claudeView.ids : []);
    setSelectionMode(claudeView?.select ?? false);
    setVisibleCount(PAGE_SIZE);
  }

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  // Everything the current filters match, also what has not been scrolled to yet.
  const allSelected = items.length > 0 && selected.length === items.length;

  const chosen = useMemo(
    () => items.filter((i) => selectedSet.has(i.id)),
    [items, selectedSet],
  );
  // Works Claude shows are exactly those files. Elsewhere a card is all its versions.
  const chosenFiles = claudeView ? chosen.length : filesIn(chosen);
  const allChosen = () => (claudeView ? Promise.resolve(chosen) : withVersions(chosen));

  const groupSelection = async () => {
    setApplying(true);
    try {
      // The first one chosen goes on the cover.
      const made = await api.group(selected, selected[0]!);
      toast.success(`${made.length} versions together`);
      clearClaudeView();
      setSelected([]);
      setSelectionMode(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not group them");
    } finally {
      setApplying(false);
      invalidate();
    }
  };

  const changeFilters = (next: ArtworkFilters) => {
    clearClaudeView();
    setSelected([]); // Nothing stays selected out of sight.
    setFilters(next);
  };

  const changeSection = (next: Section) => {
    setSelected([]);
    setVisibleCount(PAGE_SIZE);
    setSection(next);
    saveSection(next);
  };

  const moveSelection = async (target: "own" | "reference") => {
    setApplying(true);
    try {
      await moveTo(target, await allChosen());
      const label = SECTIONS.find((s) => s.key === target)!.label;
      toast.success(`${selected.length} moved to ${label}`);
      setSelected([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not move them");
    } finally {
      setApplying(false);
      invalidate(); // Also after an error: some may have moved.
      void queryClient.invalidateQueries({ queryKey: ["tags"] });
    }
  };

  const handleCopySelection = async () => {
    try {
      const works = selected
        .map((id) => items.find((i) => i.id === id))
        .filter((item): item is NonNullable<typeof item> => !!item);
      await copyWorks(works);
      toast.success(`Copied ${works.length} files`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not copy files");
    }
  };

  useEffect(() => {
    if (!isTauri || !selected.length) return;
    const onCopy = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea") || window.getSelection()?.toString()) return;
      e.preventDefault();
      void handleCopySelection();
    };
    document.addEventListener("copy", onCopy);
    return () => document.removeEventListener("copy", onCopy);
  });

  const handleDownloadZip = async () => {
    setZipping(true);
    try {
      const day = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD, local time
      if (await saveZip(() => api.exportZip(selected), `atelier-${day}.zip`)) {
        toast.success(`Zip ready with ${selected.length} files`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the zip");
    } finally {
      setZipping(false);
    }
  };

  const handleSelect = (index: number, e: MouseEvent) => {
    const id = items[index]!.id;
    if (e.shiftKey && lastIndex !== null) {
      const [a, b] = [Math.min(lastIndex, index), Math.max(lastIndex, index)];
      const range = items.slice(a, b + 1).map((i) => i.id);
      setSelected((prev) => Array.from(new Set([...prev, ...range])));
    } else {
      setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
      setLastIndex(index);
    }
  };

  const { DragSelection } = useSelectionContainer({
    isEnabled: selectionMode,
    onSelectionChange: (box) => {
      const newSelected: string[] = [];
      items.forEach((artwork) => {
        const el = cardRefs.current.get(artwork.id);
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const intersects =
          rect.left < box.left + box.width &&
          rect.left + rect.width > box.left &&
          rect.top < box.top + box.height &&
          rect.top + rect.height > box.top;
        if (intersects) newSelected.push(artwork.id);
      });
      setSelected(newSelected);
    },
  });

  const applyTagToSelection = async (tagId: number) => {
    setApplying(true);
    try {
      await Promise.all(
        (await allChosen()).map((art) =>
          api.updateArtwork(art.id, {
            tag_ids: Array.from(new Set([...art.tags.map((t) => t.id), tagId])),
          }),
        ),
      );
      toast.success(`Tag applied to ${selected.length} artworks`);
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not apply tag");
    } finally {
      setApplying(false);
    }
  };

  const handleDeleteSelection = async () => {
    try {
      const ids = (await allChosen()).map((a) => a.id);
      await deleteArtworks.mutateAsync(ids);
      toast.success(`${ids.length} files deleted`);
      setSelected([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete artworks");
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-background/85 px-4 py-3 backdrop-blur sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-4">
          <h1 className="sr-only">Atelier</h1>
          {claudeView ? (
            <div className="flex min-w-0 items-center gap-3">
              <p className="min-w-0 truncate text-xl font-semibold tracking-tight">
                {claudeView.title}{" "}
                <span className="text-sm font-normal tabular-nums tracking-normal text-muted-foreground">
                  {items.length} from Claude
                </span>
              </p>
              <Button size="sm" variant="outline" onClick={clearClaudeView}>
                Show all
              </Button>
            </div>
          ) : (
            <nav aria-label="Section" className="flex min-w-0 gap-7 overflow-x-auto sm:gap-10">
              {SECTIONS.map(({ key, label }) => (
                <button
                  key={key}
                  aria-pressed={section === key}
                  onClick={() => changeSection(key)}
                  className={`flex shrink-0 items-baseline gap-2.5 whitespace-nowrap rounded-sm py-1 text-lg font-semibold tracking-tight outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:text-xl ${
                    section === key
                      ? "text-foreground"
                      : "text-muted-foreground/80 hover:text-foreground"
                  }`}
                >
                  {label}{" "}
                  <span className="text-base font-medium tabular-nums tracking-normal text-muted-foreground sm:text-lg">
                    {counts[key].toLocaleString()}
                  </span>
                </button>
              ))}
            </nav>
          )}
          <QueueBadge />
        </div>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" className="lg:hidden">
                <SlidersHorizontal className="size-4" />
                <span className="hidden sm:inline">Filters</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-sm">
              <SheetHeader>
                <SheetTitle>Filters</SheetTitle>
              </SheetHeader>
              <div className="mt-6">
                <UploadZone />
                <div className="mt-6">
                  <FilterPanel filters={filters} onChange={changeFilters} />
                </div>
              </div>
            </SheetContent>
          </Sheet>

          {selectionMode && items.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelected(allSelected ? [] : items.map((i) => i.id))}
            >
              {allSelected ? "Deselect all" : `Select all (${items.length})`}
            </Button>
          )}
          <Button
            variant={selectionMode ? "default" : "ghost"}
            size="sm"
            onClick={() => {
              setSelectionMode((s) => !s);
              setSelected([]);
            }}
          >
            {selectionMode ? <X className="size-4" /> : <CheckSquare className="size-4" />}
            <span className="hidden sm:inline">{selectionMode ? "Done" : "Select"}</span>
          </Button>

          <div className="hidden items-center gap-0.5 sm:flex sm:gap-1">
            <Button variant="ghost" size="sm" asChild>
              <Link to="/similar" aria-label="Find versions" title="Find versions of the same work">
                <Layers className="size-4" />
                <span className="hidden xl:inline">Versions</span>
              </Link>
            </Button>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" size="sm" aria-label="Manage tags" title="Manage tags">
                  <Tags className="size-4" />
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Manage tags</DialogTitle>
                </DialogHeader>
                <TagManager />
              </DialogContent>
            </Dialog>
            {isTauri && <SettingsDialog />}
          </div>

          <div className="sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon">
                  <MoreVertical className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <TagsMenuItem />
                {isTauri && <SettingsMenuItem />}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <ThemeToggle />
        </div>
      </header>

      <div className="flex">
        <aside className="sticky top-[69px] hidden h-[calc(100vh-69px)] w-72 shrink-0 overflow-y-auto border-r border-border bg-surface px-5 py-6 lg:block">
          <UploadZone />
          <div className="mt-6">
            <FilterPanel filters={filters} onChange={changeFilters} />
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6">
          <div className="mb-6 lg:hidden">
            <UploadZone />
          </div>
          {isLoading && (
            <div className="flex justify-center py-24 text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}
          {error && (
            <p className="py-24 text-center text-sm text-destructive">
              Could not reach the archive API. Is the backend running?
            </p>
          )}
          {!isLoading && !error && !counts.all && localInsteadOfServer && (
            <div className="mx-auto max-w-md space-y-4 py-24 text-center">
              <h2 className="text-lg">This Mac&apos;s library is empty</h2>
              <p className="text-sm text-muted-foreground">
                Your works are on the server. Atelier is showing this computer because it was
                switched to it.
              </p>
              <Button onClick={() => void backToServer()}>Go back to the server</Button>
            </div>
          )}
          {!isLoading && !error && !items.length && !(localInsteadOfServer && !counts.all) && (
            <p className="py-24 text-center text-sm text-muted-foreground">
              {counts.all
                ? "Nothing in this section. Select works and move them here."
                : "Nothing here yet. Add some files to begin."}
            </p>
          )}

          <div className="relative">
            <DragSelection />
            <div className="flex flex-wrap gap-x-3 gap-y-4 [--row:130px] sm:[--row:230px]">
              {items.slice(0, visibleCount).map((artwork, index) => (
                <ArtworkCard
                  key={artwork.id}
                  artwork={artwork}
                  tileRef={(el) => {
                    if (el) cardRefs.current.set(artwork.id, el);
                    else cardRefs.current.delete(artwork.id);
                  }}
                  selected={selectedSet.has(artwork.id)}
                  selectionMode={selectionMode}
                  showSection={section === "all"}
                  onSelect={(e) => handleSelect(index, e)}
                  onOpen={() => {
                    saveOrder(items.map((i) => i.id));
                    navigate(`/artwork/${artwork.id}`);
                  }}
                />
              ))}
              {/* Takes the rest of the last row, so its photos are not stretched. */}
              <div aria-hidden className="h-0 grow-[100000]" />
            </div>
            {visibleCount < items.length && <LoadMore onVisible={showMore} />}
          </div>
        </main>
      </div>

      {selected.length > 0 && (
        <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card px-2 py-1.5 shadow-lg sm:gap-2 sm:px-3 sm:py-2">
          <div className="flex flex-col items-center px-1 leading-none sm:flex-row sm:gap-1 sm:px-2">
            <span className="text-sm font-medium sm:text-sm sm:font-normal">{selected.length}</span>
            <span className="text-[10px] text-muted-foreground sm:text-sm">selected</span>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline" disabled={applying}>
                {applying ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Tags className="size-3.5" />
                )}
                <span className="hidden sm:inline">Apply tag</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-52 p-1" align="center">
              <div className="max-h-64 overflow-y-auto">
                {tags
                  .filter((t) => !isSectionTag(t))
                  .map((t) => (
                    <button
                      key={t.id}
                      onClick={() => void applyTagToSelection(t.id)}
                      className="w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                    >
                      {t.name}
                    </button>
                  ))}
                {!tags.length && <p className="p-2 text-xs text-muted-foreground">No tags yet.</p>}
              </div>
            </PopoverContent>
          </Popover>
          {selected.length > 1 && (
            <Button
              size="sm"
              variant="outline"
              disabled={applying}
              title="Versions of the same work: keep them together"
              onClick={() => void groupSelection()}
            >
              <Layers className="size-3.5" />
              <span className="hidden sm:inline">Group</span>
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={applying}
            title="Move to My work"
            onClick={() => void moveSelection("own")}
          >
            <Palette className="size-3.5" />
            <span className="hidden sm:inline">My work</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={applying}
            title="Move to References"
            onClick={() => void moveSelection("reference")}
          >
            <Bookmark className="size-3.5" />
            <span className="hidden sm:inline">Reference</span>
          </Button>
          {isTauri && (
            <Button size="sm" variant="outline" onClick={handleCopySelection}>
              <Copy className="size-3.5" />
              <span className="hidden sm:inline">Copy</span>
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={zipping} onClick={handleDownloadZip}>
            {zipping ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Download className="size-3.5" />
            )}
            <span className="hidden sm:inline">Zip</span>
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="outline" className="text-destructive">
                <Trash2 className="size-3.5" />
                <span className="hidden sm:inline">Delete</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {selected.length} artworks?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently remove the files and their data. This cannot be undone.
                  {chosenFiles > selected.length &&
                    ` Some are groups: with all their versions, ${chosenFiles} files will go. To delete only one version, open the group.`}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDeleteSelection}>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button size="icon" variant="ghost" onClick={() => setSelected([])}>
            <X className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
