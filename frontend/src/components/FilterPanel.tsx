import { useState, type ReactNode } from "react";
import { Collapsible } from "radix-ui";
import { ChevronDown, Plus, Search, X } from "lucide-react";
import {
  IMAGE_TYPES,
  SUBJECTS,
  TECHNIQUES,
  labelize,
  type ArtworkFilters,
  type FileType,
  type ImageType,
  type SortOrder,
  type Subject,
  type Technique,
} from "@/lib/api";
import { useExtensions, useFolders, useTags, useYears } from "@/lib/queries";
import { isSectionTag } from "@/lib/sections";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TagMultiSelect } from "@/components/TagMultiSelect";

const ANY = "__any__";

const MAX_TAG_CHIPS = 14; // more than this go in a searchable list
const RECENT_YEARS = 6; // older years are grouped under "Earlier"

/** Folder labels without the part every folder shares (e.g. "ari/"). */
function shortFolderNames(folders: string[]): Map<string, string> {
  const prefix = `${folders[0]?.split("/")[0] ?? ""}/`;
  const shared = folders.length > 1 && folders.every((f) => f.startsWith(prefix));
  return new Map(folders.map((f) => [f, shared ? f.slice(prefix.length) : f]));
}

// Filters that do not narrow the results, so they don't count as "active".
const NEUTRAL_KEYS = new Set(["sort", "color_threshold"]);

function hexToRgbString(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

const OPEN_KEY = "atelier-open-filters";
function loadOpen(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/** A group that folds away and still says what is chosen inside. */
function Section({
  title,
  value,
  defaultOpen = false,
  children,
}: {
  title: string;
  value?: string | undefined;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => loadOpen()[title] ?? defaultOpen);
  const change = (next: boolean) => {
    setOpen(next);
    localStorage.setItem(OPEN_KEY, JSON.stringify({ ...loadOpen(), [title]: next }));
  };
  return (
    <Collapsible.Root open={open} onOpenChange={change}>
      <h3>
        <Collapsible.Trigger className="group flex h-11 w-full font-sans items-center gap-2 rounded-md text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="font-medium">{title}</span>
          <span className="min-w-0 flex-1 truncate text-right text-xs text-primary">{value}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
        </Collapsible.Trigger>
      </h3>
      <Collapsible.Content className="space-y-2.5 pb-4 pt-0.5">{children}</Collapsible.Content>
    </Collapsible.Root>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary/60 bg-accent text-accent-foreground"
          : "border-border text-foreground hover:bg-accent/50",
      )}
    >
      {children}
    </button>
  );
}

/** A row of mutually exclusive buttons (sort order, file type). */
function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg bg-secondary p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex-1 rounded-md px-2 py-1.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            o.value === value
              ? "bg-background font-medium text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  format = labelize,
}: {
  label: string;
  value: T | undefined;
  options: readonly T[];
  onChange: (v: T | undefined) => void;
  format?: (v: T) => string;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <Label className="text-xs font-normal text-muted-foreground">{label}</Label>
      <Select
        value={value ?? ANY}
        onValueChange={(v) => onChange(v === ANY ? undefined : (v as T))}
      >
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>Any</SelectItem>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {format(o)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "added", label: "Just added" },
];

type FileTypeChoice = FileType | "all";
const FILE_TYPE_OPTIONS: { value: FileTypeChoice; label: string }[] = [
  { value: "all", label: "All" },
  { value: "image", label: "Images" },
  { value: "video", label: "Videos" },
];

export function FilterPanel({
  filters,
  onChange,
}: {
  filters: ArtworkFilters;
  onChange: (f: ArtworkFilters) => void;
}) {
  const { data: extensions = [] } = useExtensions();
  const { data: folders = [] } = useFolders();
  const { data: years = [] } = useYears();
  const [picker, setPicker] = useState("#c86a4a");

  const set = (patch: { [K in keyof ArtworkFilters]?: ArtworkFilters[K] | undefined }) => {
    const next = { ...filters, ...patch } as Record<string, unknown>;
    for (const key of Object.keys(next)) {
      if (next[key] === undefined) delete next[key];
    }
    onChange(next as ArtworkFilters);
  };

  const { data: allTags = [] } = useTags();
  const tags = allTags.filter((t) => !isSectionTag(t)); // Those are the tabs above the grid.
  const tagIds = filters.tag_ids ?? [];
  const toggleTag = (id: number) => {
    const next = tagIds.includes(id) ? tagIds.filter((t) => t !== id) : [...tagIds, id];
    set({ tag_ids: next.length ? next : undefined });
  };
  const activeCount = Object.keys(filters).filter((k) => !NEUTRAL_KEYS.has(k)).length;
  const recentYears = years.slice(0, RECENT_YEARS);
  const earlier = years.slice(RECENT_YEARS);
  const chosen = filters.years ?? [];
  const setYears = (next: number[]) =>
    set({ years: next.length ? next.sort((a, b) => b - a) : undefined });
  const earlierChosen = earlier.length > 0 && earlier.every((y) => chosen.includes(y.year));
  const yearValue = [
    ...recentYears.filter((y) => chosen.includes(y.year)).map((y) => y.year),
    ...(earlierChosen ? ["Earlier"] : []),
  ].join(", ");
  const earlierCount = earlier.reduce((n, y) => n + y.count, 0);
  const folderNames = shortFolderNames(folders.map((f) => f.folder));
  const showsImages = filters.file_type !== "video";

  const typeValue = [
    FILE_TYPE_OPTIONS.find((o) => o.value === filters.file_type)?.label,
    ...[filters.image_type, filters.subject, filters.art_technique].map((v) => v && labelize(v)),
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="divide-y divide-border">
      <div className="space-y-2.5 pb-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search file names"
            aria-label="Search file names"
            value={filters.q ?? ""}
            onChange={(e) => set({ q: e.target.value || undefined })}
            className="pl-8"
          />
        </div>
        <Segmented
          value={filters.sort ?? "newest"}
          options={SORT_OPTIONS}
          onChange={(v) => set({ sort: v === "newest" ? undefined : v })}
        />
        {activeCount > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => onChange(filters.sort ? { sort: filters.sort } : {})}
          >
            <X className="size-3.5" /> Clear {activeCount}{" "}
            {activeCount === 1 ? "filter" : "filters"}
          </Button>
        )}
      </div>

      <Section
        title="Tags"
        defaultOpen
        value={tags
          .filter((t) => tagIds.includes(t.id))
          .map((t) => t.name)
          .join(", ")}
      >
        {tags.length > 0 && tags.length <= MAX_TAG_CHIPS ? (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <Chip key={t.id} active={tagIds.includes(t.id)} onClick={() => toggleTag(t.id)}>
                {t.name}
              </Chip>
            ))}
          </div>
        ) : (
          <TagMultiSelect
            value={tagIds}
            onChange={(ids) => set({ tag_ids: ids.length ? ids : undefined })}
          />
        )}
        <div className="flex items-center justify-between pt-1">
          <Label htmlFor="pending" className="text-sm font-normal">
            Only pending review
          </Label>
          <Switch
            id="pending"
            checked={filters.reviewed === false}
            onCheckedChange={(c) => set({ reviewed: c ? false : undefined })}
          />
        </div>
      </Section>

      {years.length > 0 && (
        <Section title="Year" defaultOpen value={yearValue}>
          <div className="flex flex-wrap gap-1.5">
            {recentYears.map(({ year, count }) => (
              <Chip
                key={year}
                active={chosen.includes(year)}
                onClick={() =>
                  setYears(
                    chosen.includes(year) ? chosen.filter((y) => y !== year) : [...chosen, year],
                  )
                }
              >
                {year}
                <span className="tabular-nums text-muted-foreground">{count}</span>
              </Chip>
            ))}
            {earlier.length > 0 && (
              <Chip
                active={earlierChosen}
                onClick={() => {
                  const rest = chosen.filter((y) => !earlier.some((e) => e.year === y));
                  setYears(earlierChosen ? rest : [...rest, ...earlier.map((e) => e.year)]);
                }}
              >
                Earlier
                <span className="tabular-nums text-muted-foreground">{earlierCount}</span>
              </Chip>
            )}
          </div>
        </Section>
      )}

      {folders.length > 0 && (
        <Section title="Folder" value={folderNames.get(filters.source_folder ?? "")}>
          <div className="flex flex-wrap gap-1.5">
            {folders.map(({ folder, count }) => (
              <Chip
                key={folder}
                active={filters.source_folder === folder}
                onClick={() =>
                  set({ source_folder: filters.source_folder === folder ? undefined : folder })
                }
              >
                <span className="max-w-40 truncate" title={folder}>
                  {folderNames.get(folder)}
                </span>
                <span className="tabular-nums text-muted-foreground">{count}</span>
              </Chip>
            ))}
          </div>
        </Section>
      )}

      <Section title="Type" value={typeValue}>
        <Segmented
          value={filters.file_type ?? "all"}
          options={FILE_TYPE_OPTIONS}
          onChange={(v) => set({ file_type: v === "all" ? undefined : v })}
        />
        {showsImages && (
          <div className="space-y-2.5 pt-1">
            <SelectField
              label="Image type"
              value={filters.image_type}
              options={IMAGE_TYPES}
              onChange={(v) => set({ image_type: v as ImageType | undefined })}
            />
            <div className="grid grid-cols-2 gap-2">
              <SelectField
                label="Subject"
                value={filters.subject}
                options={SUBJECTS}
                onChange={(v) => set({ subject: v as Subject | undefined })}
              />
              <SelectField
                label="Technique"
                value={filters.art_technique}
                options={TECHNIQUES}
                onChange={(v) => set({ art_technique: v as Technique | undefined })}
              />
            </div>
          </div>
        )}
      </Section>

      <Section
        title="Colors"
        value={filters.colors?.length ? `${filters.colors.length} chosen` : undefined}
      >
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={picker}
            onChange={(e) => setPicker(e.target.value)}
            className="size-8 cursor-pointer rounded-md border border-border bg-transparent"
            aria-label="Pick color"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => set({ colors: [...(filters.colors ?? []), hexToRgbString(picker)] })}
          >
            <Plus className="size-3.5" /> Add color
          </Button>
        </div>
        {!!filters.colors?.length && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {filters.colors.map((c) => (
                <button
                  key={c}
                  onClick={() => set({ colors: filters.colors?.filter((x) => x !== c) })}
                  aria-label="Remove color"
                  className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pl-0.5 pr-2 text-xs"
                >
                  <span className="size-5 rounded-full" style={{ backgroundColor: `rgb(${c})` }} />
                  <X className="size-3 opacity-50" />
                </button>
              ))}
            </div>
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>How close</span>
                <span className="tabular-nums">{filters.color_threshold ?? 50}</span>
              </div>
              <Slider
                min={0}
                max={200}
                step={5}
                value={[filters.color_threshold ?? 50]}
                onValueChange={([v]) => set({ color_threshold: v })}
              />
            </div>
          </>
        )}
      </Section>

      {extensions.length > 1 && (
        <Section title="File format" value={filters.file_extension?.toUpperCase()}>
          <div className="flex flex-wrap gap-1.5">
            {extensions.map((ext) => (
              <Chip
                key={ext}
                active={filters.file_extension === ext}
                onClick={() =>
                  set({ file_extension: filters.file_extension === ext ? undefined : ext })
                }
              >
                {ext.toUpperCase()}
              </Chip>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
