/**
 * What a list screen can be searched and sliced by. The screen declares this once; the search box, the filter menu and the group-by menu
 * are drawn from it, and the same declaration turns the address bar back into a typed object. Keys travel in the URL, labels are translated by the caller.
 */
export interface SearchSpec {
  filters: { key: string; label: string; /** Filters in the same group are OR-ed, different groups are AND-ed. */ group?: string }[];
  groupBy: { key: string; label: string }[];
  /** The views this screen offers, first one is the default. */
  views: ViewKind[];
}
export type ViewKind = "list" | "kanban" | "graph" | "pivot";

export interface SearchState {
  q: string;
  filters: string[];
  groupBy: string;
  view: ViewKind;
  /** The screen's first view; it is left out of the address because it is what you get without one. */
  defaultView: ViewKind;
  page: number;
}
type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

/** Read the address bar. Anything the spec does not know is ignored, so a stale link never breaks the screen. */
export function parseSearch(spec: SearchSpec, sp: Params): SearchState {
  const known = new Set(spec.filters.map((f) => f.key));
  const filters = one(sp.f).split(",").filter((k) => known.has(k));
  const g = one(sp.g);
  const view = spec.views.find((v) => v === one(sp.view)) ?? spec.views[0] ?? "list";
  return { q: one(sp.q).slice(0, 200), filters: [...new Set(filters)], groupBy: spec.groupBy.some((x) => x.key === g) ? g : "", view, defaultView: spec.views[0] ?? "list", page: Math.max(Number(one(sp.page)) || 1, 1) };
}

/** An address for the same screen with some parts of the search changed. Changing anything but the page goes back to page 1. */
export function searchHref(base: string, state: SearchState, patch: Partial<SearchState> = {}): string {
  const s = { ...state, ...patch, ...("page" in patch ? {} : { page: 1 }) };
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  if (s.filters.length) p.set("f", s.filters.join(","));
  if (s.groupBy) p.set("g", s.groupBy);
  if (s.view !== s.defaultView) p.set("view", s.view);
  if (s.page > 1) p.set("page", String(s.page));
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

/** The values of the active filters in one group, for the service layer (`status:draft` -> `draft`). */
export function filterValues(state: SearchState, prefix: string): string[] {
  return state.filters.filter((k) => k.startsWith(prefix + ":")).map((k) => k.slice(prefix.length + 1));
}
