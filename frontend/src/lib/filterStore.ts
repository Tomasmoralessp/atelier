import type { ArtworkFilters } from "./api";

const KEY = "atelier-filters";

export function saveFilters(filters: ArtworkFilters) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(KEY, JSON.stringify(filters));
}

export function loadFilters(): ArtworkFilters {
  if (typeof window === "undefined") return {};
  try {
    const { year, until_year, source_folder, ...filters } = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
    return (year && !filters.years ? { ...filters, years: [year] } : filters) as ArtworkFilters;
  } catch {
    return {};
  }
}
