import Link from "next/link";
import { listEmployees, type EmployeeRow } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

/** Who reports to whom, as a tree from the people with no manager (or whose manager is outside what you may see). */
export default async function OrgChart() {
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
  // A loop of managers (A manages B manages A) would leave everyone in it without a root: show them from the first of the loop instead of hiding them.
  const seen = new Set<string>();
  const mark = (r: EmployeeRow) => { if (seen.has(r.id)) return; seen.add(r.id); (kids.get(r.id) ?? []).forEach(mark); };
  roots.forEach(mark);
  const lost = rows.filter((r) => !seen.has(r.id));
  for (const r of lost) if (!seen.has(r.id)) { roots.push(r); mark(r); }
  const node = (r: EmployeeRow, path: Set<string>): React.ReactNode => (
    <li key={r.id}>
      <Link href={`/hr/employees/${r.id}`} className="org-card"><b>{r.name}</b><span className="muted">{[r.job_name, r.department_name].filter(Boolean).join(" · ") || "—"}</span></Link>
      {!path.has(r.id) && (kids.get(r.id) ?? []).length > 0 && <ul>{(kids.get(r.id) ?? []).map((k) => node(k, new Set([...path, r.id])))}</ul>}
    </li>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("Organisation chart") }]} />
      {roots.length === 0 ? <p className="muted">{t("Nobody to show yet.")}</p> : <ul className="org-tree">{roots.map((r) => node(r, new Set()))}</ul>}
    </main>
  );
}
