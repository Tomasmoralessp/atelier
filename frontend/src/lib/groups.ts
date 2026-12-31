import { api, type Artwork } from "@/lib/api";

/** The same for all the versions of a work. */
export const groupKey = (work: Artwork) => work.group_id ?? work.id;

/**
 * One work per group, where its first version was. The cover stands for the group; if the
 * filters leave the cover out, the first version they do let through.
 */
export function collapse(works: Artwork[]): Artwork[] {
  const shown = new Map<string, Artwork>();
  for (const work of works) {
    const key = groupKey(work);
    if (!shown.has(key) || work.id === key) shown.set(key, work); // set() keeps the first place.
  }
  return [...shown.values()];
}

/** How many files these cards stand for. */
export const filesIn = (works: Artwork[]) =>
  works.reduce((total, work) => total + Math.max(1, work.group_size ?? 1), 0);

/** These works and all their versions, also those the filters hide. */
export async function withVersions(works: Artwork[]): Promise<Artwork[]> {
  const all = new Map<string, Artwork>();
  for (const work of works) {
    const versions = (work.group_size ?? 0) > 1 ? await api.versions(work.id) : [work];
    versions.forEach((version) => all.set(version.id, version));
  }
  return [...all.values()];
}
