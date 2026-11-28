import { useState, type ReactNode } from "react";
import { Plus, RotateCcw, Search, X } from "lucide-react";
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
import { useExtensions, useFolders, useYears } from "@/lib/queries";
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

// Filters that do not narrow the results, so they don't count as "active".
const NEUTRAL_KEYS = new Set(["sort", "color_threshold"]);

function hexToRgbString(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5 py-5 last:pb-0">
      <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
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
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border text-foreground hover:border-primary/50 hover:bg-accent/50",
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
    <div className="flex rounded-lg border border-border p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex-1 rounded-md px-2 py-1.5 text-xs transition-colors",
            o.value === value
              ? "bg-primary text-primary-foreground shadow-sm"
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

  const activeCount = Object.keys(filters).filter((k) => !NEUTRAL_KEYS.has(k)).length;
  const showsImages = filters.file_type !== "video";

  return (
    <div className="divide-y divide-border">
      <div className="space-y-3 pb-5">
        <div className="flex h-7 items-center justify-between">
          <h2 className="text-sm font-medium">Filters</h2>
          {activeCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => onChange(filters.sort ? { sort: filters.sort } : {})}
            >
              <RotateCcw className="size-3" /> Clear {activeCount}
            </Button>
          )}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search file names"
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
      </div>

      {years.length > 0 && (
        <Section title="Year">
          <div className="flex flex-wrap gap-1.5">
            <Chip active={!filters.year} onClick={() => set({ year: undefined })}>
              All
            </Chip>
            {years.map(({ year, count }) => (
              <Chip
                key={year}
                active={filters.year === year}
                onClick={() => set({ year: filters.year === year ? undefined : year })}
              >
                {year}
                <span className="text-[10px] opacity-60">{count}</span>
              </Chip>
            ))}
          </div>
        </Section>
      )}

      <Section title="Kind">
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

      <Section title="Colors">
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

      <Section title="Organize">
        <TagMultiSelect
          value={filters.tag_ids ?? []}
          onChange={(ids) => set({ tag_ids: ids.length ? ids : undefined })}
        />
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

      {(folders.length > 0 || extensions.length > 1) && (
        <Section title="Source">
          <div className="grid grid-cols-2 gap-2">
            {folders.length > 0 && (
              <div className={extensions.length > 1 ? "" : "col-span-2"}>
                <SelectField
                  label="Folder"
                  value={filters.source_folder}
                  options={folders}
                  format={(f) => f}
                  onChange={(v) => set({ source_folder: v })}
                />
              </div>
            )}
            {extensions.length > 1 && (
              <div className={folders.length > 0 ? "" : "col-span-2"}>
                <SelectField
                  label="Format"
                  value={filters.file_extension}
                  options={extensions}
                  format={(e) => e.toUpperCase()}
                  onChange={(v) => set({ file_extension: v })}
                />
              </div>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
