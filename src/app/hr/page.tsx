import Link from "next/link";
import { listDepartments, listEmployees, listLeave, myEmployee, whoIsOut } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { parseSearch, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";
const PAGE = 24;

export default async function HrHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const departments = await orNotFound(listDepartments(s));
  const spec: SearchSpec = {
    filters: [{ key: "state:active", label: t("Working here"), group: "state" }, { key: "state:left", label: t("Left"), group: "state" }, ...departments.map((d) => ({ key: `dept:${d.id}`, label: d.name, group: "dept" }))],
    groupBy: [],
    views: ["kanban", "list"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const dept = state.filters.find((f) => f.startsWith("dept:"))?.slice(5);
  const wantState = has("state:left") && !has("state:active") ? "left" : has("state:left") ? undefined : "active";
  const [{ rows, total }, out, toDecide, me, canAdd] = await Promise.all([
    orNotFound(listEmployees(s, { q: state.q, state: wantState, departmentId: dept, page: state.page, pageSize: PAGE })),
    whoIsOut(s).catch(() => []),
    listLeave(s, { toDecide: true, pageSize: 1 }).catch(() => ({ total: 0 })),
    myEmployee(s).catch(() => null),
    userCan(s, "hr.employee", "create"),
  ]);
  const base = "/hr";
  const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase() ?? "").join("");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People") }]} actions={canAdd && <Link className="btn" href="/hr/employees/new">{t("New employee")}</Link>}
        search={{ base, spec, state, placeholder: t("Search by name, job or email") }} pager={{ base, state, total, pageSize: PAGE }} views={{ base, spec, state }} />
      <ListBanner tiles={[
        { label: t("Out today"), count: out.length, href: "/hr/leave", tone: "info" },
        { label: t("Waiting for my decision"), count: toDecide.total, href: "/hr/leave?f=decide", tone: "warn" },
        ...(me ? [{ label: t("My time off"), count: 0, href: "/hr/leave", tone: "ok" as const }] : []),
      ]} />
      {out.length > 0 && <p className="muted">{t("Out today: {names}", { names: out.map((o) => `${o.employee_name} (${o.type_name})`).join(", ") })}</p>}
      {state.view === "kanban" ? (
        <div className="dgrid">
          {rows.map((e) => (
            <Link key={e.id} href={`/hr/employees/${e.id}`} className="dcard" style={{ color: "inherit" }}>
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <span className="avatar" style={{ width: 44, height: 44, fontSize: "1rem" }}>{initials(e.name)}</span>
                <div><h3 style={{ margin: 0 }}>{e.name}</h3><p className="muted" style={{ margin: 0 }}>{e.job_name ?? "—"}{e.department_name ? ` · ${e.department_name}` : ""}</p></div>
              </div>
              <p className="muted">{e.work_email ?? ""}{e.work_phone ? ` · ${e.work_phone}` : ""}</p>
              {e.state === "left" && <span className="badge">{t("Left")}</span>}
            </Link>
          ))}
          {rows.length === 0 && <p className="muted">{t("Nobody here yet.")}</p>}
        </div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Name")}</th><th>{t("Job")}</th><th>{t("Department")}</th><th>{t("Manager")}</th><th>{t("Work email")}</th></tr></thead>
          <tbody>
            {rows.map((e) => <tr key={e.id}><td><Link href={`/hr/employees/${e.id}`}>{e.name}</Link> <span className="muted">{e.number}</span> {e.state === "left" && <span className="badge">{t("Left")}</span>}</td><td>{e.job_name ?? ""}</td><td>{e.department_name ?? ""}</td><td>{e.manager_name ?? ""}</td><td>{e.work_email ?? ""}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nobody here yet.")}</td></tr>}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
