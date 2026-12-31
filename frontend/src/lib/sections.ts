import { api, type Artwork, type Tag } from "@/lib/api";

/**
 * Own work and other people's images, kept apart. Stored as two tags, so it works with any
 * server. mcp/atelier_mcp.py uses the same names: it hides references and only exports own work.
 */
export type Section = "all" | "own" | "reference" | "unsorted";

export const SECTIONS: { key: Section; label: string }[] = [
  { key: "all", label: "All" },
  { key: "own", label: "My work" },
  { key: "reference", label: "References" },
  { key: "unsorted", label: "Unsorted" },
];
const TAGS = { own: "own work", reference: "reference" } as const;

export const isSectionTag = (tag: Tag) => tag.name === TAGS.own || tag.name === TAGS.reference;

export function sectionOf(work: Artwork): Exclude<Section, "all"> {
  // Marked as both (by hand): treat it as a reference, the safe side.
  if (work.tags.some((t) => t.name === TAGS.reference)) return "reference";
  return work.tags.some((t) => t.name === TAGS.own) ? "own" : "unsorted";
}

const BATCH = 8;

export async function moveTo(section: keyof typeof TAGS, works: Artwork[]) {
  const tag = await api.createTag(TAGS[section]); // Returns the existing one if there is one.
  for (let i = 0; i < works.length; i += BATCH) {
    await Promise.all(
      works.slice(i, i + BATCH).map((w) =>
        api.updateArtwork(w.id, {
          tag_ids: [...w.tags.filter((t) => !isSectionTag(t)).map((t) => t.id), tag.id],
        }),
      ),
    );
  }
}

const KEY = "atelier-section";
export const saveSection = (section: Section) => sessionStorage.setItem(KEY, section);
export function loadSection(): Section {
  const saved = sessionStorage.getItem(KEY);
  return SECTIONS.find((s) => s.key === saved)?.key ?? "all";
}
