import Link from "next/link";
import { getT } from "@/i18n/server";
import { SearchBar } from "./search-bar";
import { searchHref, type SearchSpec, type SearchState, type ViewKind } from "./search";

export interface Crumb { label: string; href?: string }

/** The strip above every list and record: where you are, what you can do, the search in the middle, and the pager and view switcher on the right. */
export async function ControlPanel({
  crumbs,
  actions,
  search,
  pager,
  views,
  children,
}: {
  crumbs: Crumb[];
  /** Buttons next to the title ("New"). */
  actions?: React.ReactNode;
  search?: { base: string; spec: SearchSpec; state: SearchState; placeholder: string };
  pager?: { base: string; state: SearchState; total: number; pageSize: number };
  views?: { base: string; spec: SearchSpec; state: SearchState };
  /** The middle of the panel on screens without search (a record's own buttons). */
  children?: React.ReactNode;
}) {
  const t = await getT();
  return (
    <div className="cpanel">
      <div className="cp-left">
        <nav className="cp-crumbs" aria-label={t("Breadcrumb")}>
          {crumbs.map((c, i) => (i < crumbs.length - 1 && c.href ? <span key={i}><Link href={c.href}>{c.label}</Link><i aria-hidden="true">/</i></span> : <h1 key={i}>{c.label}</h1>))}
        </nav>
        {actions && <div className="cp-actions">{actions}</div>}
      </div>
      <div className="cp-mid">{search ? <SearchBar {...search} /> : children}</div>
      <div className="cp-right">
        {pager && <Pager {...pager} />}
        {views && views.spec.views.length > 1 && <ViewSwitcher {...views} />}
      </div>
    </div>
  );
}

async function Pager({ base, state, total, pageSize }: { base: string; state: SearchState; total: number; pageSize: number }) {
  const t = await getT();
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const from = total === 0 ? 0 : (state.page - 1) * pageSize + 1;
  const to = Math.min(state.page * pageSize, total);
  return (
    <div className="pager" aria-label={t("Pages")}>
      <span>{from}-{to} / {total}</span>
      {state.page > 1 ? <Link href={searchHref(base, state, { page: state.page - 1 })} aria-label={t("Previous")}>‹</Link> : <span className="off" aria-hidden="true">‹</span>}
      {state.page < pages ? <Link href={searchHref(base, state, { page: state.page + 1 })} aria-label={t("Next")}>›</Link> : <span className="off" aria-hidden="true">›</span>}
    </div>
  );
}

const VIEW_ICON: Record<ViewKind, string> = {
  list: "M3 5h14M3 10h14M3 15h14",
  kanban: "M3 4h4v12H3zM8.5 4h4v8h-4zM14 4h3v5h-3z",
  graph: "M4 16V9M9 16V4M14 16v-5",
  pivot: "M3 3h14v14H3zM3 8h14M8 8v9",
};

/** Icons for the views a screen offers; the current one is filled. Filters and grouping are kept when switching. */
export async function ViewSwitcher({ base, spec, state }: { base: string; spec: SearchSpec; state: SearchState }) {
  const t = await getT();
  const name: Record<ViewKind, string> = { list: t("List"), kanban: t("Board"), graph: t("Graph"), pivot: t("Pivot") };
  return (
    <div className="views" role="group" aria-label={t("Views")}>
      {spec.views.map((v) => (
        <Link key={v} href={searchHref(base, state, { view: v })} className={state.view === v ? "on" : ""} aria-current={state.view === v ? "true" : undefined} aria-label={name[v]} title={name[v]}>
          <svg viewBox="0 0 20 20" width="18" height="18" fill={v === "kanban" && state.view === v ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={VIEW_ICON[v]} /></svg>
        </Link>
      ))}
    </div>
  );
}
