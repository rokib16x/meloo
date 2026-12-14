/**
 * What a list screen can be searched and sliced by. The screen declares this once; the search box, the filter menu and the group-by menu
 * are drawn from it, and the same declaration turns the address bar back into a typed object. Keys travel in the URL, labels are translated by the caller.
 */
export interface SearchSpec {
  filters: { key: string; label: string; /** Filters in the same group are OR-ed, different groups are AND-ed. */ group?: string }[];
  groupBy: { key: string; label: string }[];
  /** Fields a typed text can be searched in ("Search Customer for: …"). The first is what plain Enter searches. Keys are whitelisted: the service maps each to its own SQL. */
  fields?: { key: string; label: string }[];
  /** Date fields that can be narrowed to a period (this month, last quarter, ...). */
  dates?: { key: string; label: string }[];
  /** The views this screen offers, first one is the default. */
  views: ViewKind[];
  /** Filters applied when the screen is opened without any (a removable chip, e.g. "Working here"). Removing them all is remembered in the address. */
  defaults?: string[];
}
export type ViewKind = "list" | "kanban" | "graph" | "pivot" | "gantt";

export interface SearchState {
  q: string;
  /** Typed text per searchable field; several values in one field are OR-ed, different fields AND-ed. */
  terms: Record<string, string[]>;
  /** A period per date field. */
  dates: Record<string, Period>;
  filters: string[];
  groupBy: string;
  view: ViewKind;
  /** The screen's first view; it is left out of the address because it is what you get without one. */
  defaultView: ViewKind;
  /** The screen's default filters, so links can tell "as opened" from "cleared". */
  defaults?: string[];
  page: number;
}
type Params = Record<string, string | string[] | undefined>;

export const PERIODS = ["this_month", "last_month", "this_quarter", "last_quarter", "this_year", "last_year"] as const;
export type Period = (typeof PERIODS)[number];
const many = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []);

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

/** Read the address bar. Anything the spec does not know is ignored, so a stale link never breaks the screen. */
export function parseSearch(spec: SearchSpec, sp: Params): SearchState {
  const known = new Set(spec.filters.map((f) => f.key));
  const defaults = (spec.defaults ?? []).filter((k) => known.has(k));
  // No `f` at all means "just opened": use the screen's defaults. An empty `f=` means the person removed them.
  const filters = sp.f === undefined ? defaults : one(sp.f).split(",").filter((k) => known.has(k));
  const g = one(sp.g);
  const view = spec.views.find((v) => v === one(sp.view)) ?? spec.views[0] ?? "list";
  const fields = new Set((spec.fields ?? []).map((f) => f.key));
  const terms: Record<string, string[]> = {};
  for (const raw of many(sp.s).slice(0, 20)) {
    const i = raw.indexOf(":");
    const k = raw.slice(0, i), v = raw.slice(i + 1).trim().slice(0, 200);
    if (i > 0 && fields.has(k) && v && !(terms[k] ??= []).includes(v)) terms[k]!.push(v);
  }
  const dateKeys = new Set((spec.dates ?? []).map((d) => d.key));
  const dates: Record<string, Period> = {};
  for (const raw of one(sp.d).split(",")) {
    const [k, p] = raw.split(":");
    if (k && dateKeys.has(k) && (PERIODS as readonly string[]).includes(p ?? "")) dates[k] = p as Period;
  }
  return { q: one(sp.q).slice(0, 200), terms, dates, filters: [...new Set(filters)], groupBy: spec.groupBy.some((x) => x.key === g) ? g : "", view, defaultView: spec.views[0] ?? "list", defaults, page: Math.max(Number(one(sp.page)) || 1, 1) };
}

/** An address for the same screen with some parts of the search changed. Changing anything but the page goes back to page 1.
 *  `base` may carry its own fixed query (`/billing?type=customer`); the search is added after it. */
export function searchHref(base: string, state: SearchState, patch: Partial<SearchState> = {}): string {
  const s = { ...state, ...patch, ...("page" in patch ? {} : { page: 1 }) };
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  for (const [k, vs] of Object.entries(s.terms ?? {})) for (const v of vs) p.append("s", `${k}:${v}`);
  const d = Object.entries(s.dates ?? {}).map(([k, v]) => `${k}:${v}`).join(",");
  if (d) p.set("d", d);
  const same = s.filters.length === (s.defaults ?? []).length && s.filters.every((f) => s.defaults!.includes(f));
  if (!same || (s.defaults ?? []).length === 0) { if (s.filters.length) p.set("f", s.filters.join(",")); else if ((s.defaults ?? []).length) p.set("f", ""); }
  if (s.groupBy) p.set("g", s.groupBy);
  if (s.view !== s.defaultView) p.set("view", s.view);
  if (s.page > 1) p.set("page", String(s.page));
  const qs = p.toString();
  return qs ? `${base}${base.includes("?") ? "&" : "?"}${qs}` : base;
}

/** The values of the active filters in one group, for the service layer (`status:draft` -> `draft`). */
export function filterValues(state: SearchState, prefix: string): string[] {
  return state.filters.filter((k) => k.startsWith(prefix + ":")).map((k) => k.slice(prefix.length + 1));
}

/** The values typed for one searchable field. */
export function termValues(state: SearchState, field: string): string[] {
  return state.terms[field] ?? [];
}

/** The first and the day after the last day of a period, as ISO dates (from inclusive, to exclusive), counted from `today`. */
export function periodRange(p: Period, today = new Date()): { from: string; to: string } {
  const y = today.getFullYear(), m = today.getMonth(), q = Math.floor(m / 3) * 3;
  const d = (yy: number, mm: number) => { const x = new Date(Date.UTC(yy, mm, 1)); return x.toISOString().slice(0, 10); };
  switch (p) {
    case "this_month": return { from: d(y, m), to: d(y, m + 1) };
    case "last_month": return { from: d(y, m - 1), to: d(y, m) };
    case "this_quarter": return { from: d(y, q), to: d(y, q + 3) };
    case "last_quarter": return { from: d(y, q - 3), to: d(y, q) };
    case "this_year": return { from: d(y, 0), to: d(y + 1, 0) };
    case "last_year": return { from: d(y - 1, 0), to: d(y, 0) };
  }
}

/** The date range a screen's date field is narrowed to, if any. */
export function dateRange(state: SearchState, field: string): { from: string; to: string } | undefined {
  const p = state.dates[field];
  return p ? periodRange(p) : undefined;
}
