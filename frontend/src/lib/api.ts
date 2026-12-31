/** Where the library lives: the local backend, or a server such as the NAS. */
export let API_BASE = "";
/** The backend on this computer, which classifies imports (same as API_BASE in local mode). */
export let LOCAL_BASE = "";

export function setApiBase(url: string, localUrl: string = url) {
  API_BASE = url;
  LOCAL_BASE = localUrl;
}

export type FileType = "image" | "video";

export const IMAGE_TYPES = [
  "photograph",
  "painting",
  "drawing",
  "illustration",
  "comic_art",
  "graphic_design",
  "logo",
  "product_design",
  "screenshot",
  "document",
  "meme",
] as const;

export const SUBJECTS = ["landscape", "person", "animal", "abstract", "object"] as const;

export const TECHNIQUES = [
  "watercolor",
  "oil",
  "acrylic",
  "pencil_sketch",
  "ink",
  "collage",
  "vector_art",
] as const;

export type ImageType = (typeof IMAGE_TYPES)[number];
export type Subject = (typeof SUBJECTS)[number];
export type Technique = (typeof TECHNIQUES)[number];

export interface Tag {
  id: number;
  name: string;
}

export interface ArtworkColor {
  r: number;
  g: number;
  b: number;
  percentage: number;
}

export interface Artwork {
  id: string;
  file_type: FileType;
  file_extension: string;
  file_path: string;
  file_url: string;
  image_type: ImageType | null;
  subject: Subject | null;
  art_technique: Technique | null;
  tags: Tag[];
  reviewed: boolean;
  /** False while waiting in the queue to be classified. */
  classified: boolean;
  thumb_url: string | null;
  /** Capture date (EXIF) or the original file's date, ISO string. */
  taken_at: string | null;
  added_at: string | null;
  original_name: string | null;
  source_folder: string | null;
  /** Versions of one work share this: the id of the cover. Missing on older servers. */
  group_id?: string | null;
  /** How many versions there are; 0 when it stands alone. */
  group_size?: number;
  colors: ArtworkColor[];
}

export type SortOrder = "newest" | "oldest" | "added";

export interface ArtworkFilters {
  sort?: SortOrder;
  /** Any of these years. */
  years?: number[];
  /** Search in original file names. */
  q?: string;
  file_type?: FileType;
  image_type?: ImageType;
  subject?: Subject;
  art_technique?: Technique;
  tag_ids?: number[];
  reviewed?: boolean;
  colors?: string[];
  color_threshold?: number;
  file_extension?: string;
}

export interface ImportSummary {
  imported: string[];
  duplicates: string[];
  skipped: { name: string; reason: string }[];
}

export interface Health {
  status: string;
  mode: "local" | "remote";
  data_dir: string;
  local_import: boolean;
}

export interface BackupResult {
  backup_dir: string;
  files_copied: number;
  finished_at: string;
}

export function emptySummary(): ImportSummary {
  return { imported: [], duplicates: [], skipped: [] };
}

export function mergeSummary(into: ImportSummary, next: ImportSummary) {
  into.imported.push(...next.imported);
  into.duplicates.push(...next.duplicates);
  into.skipped.push(...next.skipped);
}

const postJson = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** POST to the local backend (imports and backups always run on this computer). */
function postLocal<T>(path: string, body: unknown) {
  return request<T>(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    LOCAL_BASE,
  );
}

export function assetUrl(fileUrl: string) {
  if (!fileUrl) return "";
  if (/^https?:\/\//.test(fileUrl)) return fileUrl;
  return `${API_BASE}${fileUrl.startsWith("/") ? "" : "/"}${fileUrl}`;
}

/** Formats the web view cannot play: the server makes an MP4 copy. */
export const needsCopy = (work: Artwork) => ["avi", "mkv"].includes(work.file_extension);

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function labelize(value: string | null | undefined) {
  if (!value) return "—";
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const DELETE_BATCH = 25;

async function request<T>(path: string, init?: RequestInit, base = API_BASE): Promise<T> {
  const res = await fetch(`${base}${path}`, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function toSearch(filters: ArtworkFilters) {
  const p = new URLSearchParams();
  if (filters.sort) p.set("sort", filters.sort);
  if (filters.years?.length) {
    p.set("date_from", `${Math.min(...filters.years)}-01-01`);
    p.set("date_to", `${Math.max(...filters.years)}-12-31`);
  }
  if (filters.q?.trim()) p.set("q", filters.q.trim());
  if (filters.file_type) p.set("file_type", filters.file_type);
  if (filters.image_type) p.set("image_type", filters.image_type);
  if (filters.subject) p.set("subject", filters.subject);
  if (filters.art_technique) p.set("art_technique", filters.art_technique);
  if (filters.file_extension) p.set("file_extension", filters.file_extension);
  if (typeof filters.reviewed === "boolean") p.set("reviewed", String(filters.reviewed));
  filters.tag_ids?.forEach((id) => p.append("tag_ids", String(id)));
  if (filters.colors?.length) {
    filters.colors.forEach((c) => p.append("colors", c));
    p.set("color_threshold", String(filters.color_threshold ?? 50));
  }
  const q = p.toString();
  return q ? `?${q}` : "";
}

export const api = {
  queue: () => request<{ pending: number }>(`/queue?limit=0`),
  worker: () => request<{ enabled: boolean; processed: number; last_error: string | null }>(
    `/worker`, undefined, LOCAL_BASE,
  ),
  health: (base = API_BASE) => request<Health>(`/health`, undefined, base),
  scanFolder: (folder: string) =>
    postLocal<{ files: string[]; skipped: ImportSummary["skipped"] }>(`/import/scan`, { folder }),
  importFiles: (paths: string[], root?: string) =>
    postLocal<ImportSummary>(`/import/files`, { paths, root }),
  backup: (destination: string) => postLocal<BackupResult>(`/backup`, { destination }),
  listArtworks: async (filters: ArtworkFilters) => {
    const works = await request<Artwork[]>(`/artworks/${toSearch(filters)}`);
    const { years } = filters;
    if (!years || years.length < 2) return works;
    // The server takes one range of dates: drop the years in between that were not chosen.
    return works.filter((w) => years.includes(Number((w.taken_at ?? w.added_at)?.slice(0, 4))));
  },
  getArtwork: (id: string) => request<Artwork>(`/artworks/${id}`),
  extensions: () => request<string[]>(`/artworks/extensions`),
  years: () => request<{ year: number; count: number }[]>(`/artworks/years`),
  listTags: () => request<Tag[]>(`/tags/`),
  createTag: (name: string) =>
    request<Tag>(`/tags/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }),
  deleteTag: (id: number) => request<void>(`/tags/${id}`, { method: "DELETE" }),
  // In small groups: hundreds in one request can outlast the app's wait ("Load failed").
  deleteArtworks: async (ids: string[]) => {
    for (let i = 0; i < ids.length; i += DELETE_BATCH) {
      await request<boolean>(`/artworks/`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ artwork_ids: ids.slice(i, i + DELETE_BATCH) }),
      });
    }
  },
  /** All the versions of a work, the cover first. */
  versions: (id: string) => request<Artwork[]>(`/groups/${id}`),
  /** Put versions together, or change the cover of a group. */
  group: (ids: string[], cover: string) =>
    request<Artwork[]>(`/groups`, postJson({ artwork_ids: ids, cover_id: cover })),
  separate: (ids: string[]) => request(`/groups/separate`, postJson({ artwork_ids: ids })),
  /** Different works: not proposed together again. With others: none of ids goes with them. */
  notSimilar: (ids: string[], others: string[] = []) =>
    request(`/groups/not-similar`, postJson({ artwork_ids: ids, others })),
  suggestions: () => request<{ pending: number; sets: Artwork[][] }>(`/groups/suggestions`),
  /** For AVI and MKV: the MP4 copy the server makes, and whether it is ready. */
  playable: (id: string) =>
    request<{ status: "ready" | "working" | "failed" | "unavailable"; url: string }>(
      `/playable/${id}`,
    ),
  /** Store a file with its details already known. */
  ingest: (file: File, metadata: Record<string, unknown>) => {
    const form = new FormData();
    form.append("file", file);
    form.append("metadata", JSON.stringify(metadata));
    return request<{ status: string }>(`/artworks/ingest`, { method: "POST", body: form });
  },
  exportZip: async (ids: string[]): Promise<Blob> => {
    const res = await fetch(`${API_BASE}/artworks/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artwork_ids: ids }),
    });
    if (!res.ok) throw new Error((await res.text()) || `Export failed (${res.status})`);
    return res.blob();
  },
  updateArtwork: (
    id: string,
    patch: {
      subject?: Subject | null;
      image_type?: ImageType | null;
      art_technique?: Technique | null;
      tag_ids?: number[];
      reviewed?: boolean;
    },
  ) => {
    const p = new URLSearchParams();
    if (patch.subject) p.set("subject", patch.subject);
    if (patch.image_type) p.set("image_type", patch.image_type);
    if (patch.art_technique) p.set("art_technique", patch.art_technique);
    if (typeof patch.reviewed === "boolean") p.set("reviewed", String(patch.reviewed));
    patch.tag_ids?.forEach((id2) => p.append("tag_ids", String(id2)));
    const q = p.toString();
    return request<Artwork>(`/artworks/${id}${q ? `?${q}` : ""}`, { method: "PATCH" });
  },
  upload: (files: File[], onProgress?: (pct: number) => void) =>
    new Promise<ImportSummary>((resolve, reject) => {
      const form = new FormData();
      files.forEach((f) => {
        form.append("files", f);
        form.append("last_modified", String(f.lastModified));
      });
      const xhr = new XMLHttpRequest();
      // Straight to the library: on a server, files join its queue at once.
      xhr.open("POST", `${API_BASE}/artworks`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            reject(new Error("Unexpected response from server"));
          }
        } else reject(new Error(xhr.responseText || `Upload failed (${xhr.status})`));
      };
      xhr.onerror = () => reject(new Error("Network error during upload"));
      xhr.send(form);
    }),
};
