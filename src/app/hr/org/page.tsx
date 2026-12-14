import Link from "next/link";
import { listEmployees, type EmployeeRow } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { Avatar } from "../../ui/avatar";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

const BANDS = ["var(--primary-solid)", "var(--ok)", "var(--info)", "var(--bad)", "var(--warn)", "var(--meloo-ink)"];
const band = (name: string) => BANDS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % BANDS.length]!;

/** Who reports to whom. Start from the top, or from `?root=` to look at one person's team; "N people" goes one level down. */
export default async function OrgChart({ searchParams }: { searchParams: Promise<{ root?: string; q?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const { rows } = await orNotFound(listEmployees(s, { state: "active", pageSize: 200 }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const kids = new Map<string, EmployeeRow[]>();
  const roots: EmployeeRow[] = [];
  for (const r of rows) {
    if (r.manager_id && byId.has(r.manager_id) && r.manager_id !== r.id) kids.set(r.manager_id, [...(kids.get(r.manager_id) ?? []), r]);
    else roots.push(r);
  }
  // A loop of managers would leave everyone in it without a root: show the first of the loop as a top person instead of hiding them.
  const seen = new Set<string>();
  const mark = (r: EmployeeRow) => { if (seen.has(r.id)) return; seen.add(r.id); (kids.get(r.id) ?? []).forEach(mark); };
  roots.forEach(mark);
  for (const r of rows) if (!seen.has(r.id)) { roots.push(r); mark(r); }

  const root = sp.root ? byId.get(sp.root) : undefined;
  const q = (sp.q ?? "").trim().toLowerCase();
  const shown = (root ? kids.get(root.id) ?? [] : roots).filter((r) => !q || `${r.name} ${r.job_title ?? r.job_name ?? ""}`.toLowerCase().includes(q));
  const chain: EmployeeRow[] = [];
  for (let c = root; c && chain.length < 20 && !chain.includes(c); c = c.manager_id ? byId.get(c.manager_id) : undefined) chain.unshift(c);
  const up = root?.manager_id && byId.has(root.manager_id) ? `/hr/org?root=${root.manager_id}` : "/hr/org";
  return (
    <main>
      <div className="cpanel">
        <div className="cp-left"><nav className="cp-crumbs stack"><span className="cp-parents"><Link href="/hr">{t("Employees")}</Link></span><h1>{t("Organisation chart")}</h1></nav></div>
        <div className="cp-mid">
          <form action="/hr/org" className="sbar-field" role="search">
            {sp.root && <input type="hidden" name="root" value={sp.root} />}
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search by name or job")} aria-label={t("Search")} />
          </form>
        </div>
        <div className="cp-right"><span className="pager"><span>{t("{n} people", { n: shown.length })}</span></span></div>
      </div>
      {root && (
        <div className="orgtop">
          <nav className="orgtrail" aria-label={t("Breadcrumb")}>
            <Link href="/hr/org">{t("Everyone")}</Link>
            {chain.slice(0, -1).map((c) => <span key={c.id}>›<Link href={`/hr/org?root=${c.id}`}>{c.name}</Link></span>)}
          </nav>
          <Link href={`/hr/employees/${root.id}`} className="orgboss"><Avatar name={root.name} photo={root.photo} size={44} /><span><b>{root.name}</b><small className="muted">{root.job_title ?? root.job_name ?? ""}</small></span></Link>
          <Link href={up} className="btn ghost small" style={{ marginLeft: 0 }}>↑ {t("Up one level")}</Link>
          <div className="orgline" aria-hidden="true" />
        </div>
      )}
      {shown.length === 0 ? <p className="muted">{t("Nobody to show yet.")}</p> : (
        <div className="orggrid">
          {shown.map((r) => {
            const n = (kids.get(r.id) ?? []).length;
            return (
              <article className="orgcard" key={r.id}>
                <div className="orgcard-band" style={{ background: band(r.name) }} />
                <Link href={`/hr/employees/${r.id}`} className="orgcard-pic"><Avatar name={r.name} photo={r.photo} size={64} /></Link>
                <h3><Link href={`/hr/employees/${r.id}`}>{r.name}</Link><span className="dot ok" title={t("Working here")} /></h3>
                <p className="muted">{r.job_title ?? r.job_name ?? "—"}</p>
                {r.department_name && <p className="muted orgcard-dept">{r.department_name}</p>}
                {n > 0 && <Link href={`/hr/org?root=${r.id}`} className="orgcard-more">▸ {t("{n} people", { n })}</Link>}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
