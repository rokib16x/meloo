import Link from "next/link";
import { departmentHeadcount, listDepartments, listEmployees, listLeave, myEmployee, whoIsOut } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { AllCheck, RowCheck, Selectable } from "../ui/kit/list-selection";
import { listPlans } from "@modules/hr/plans";
import { launchPlanBulk } from "./actions";
import { filterValues, parseSearch, searchHref, termValues, type SearchSpec } from "../ui/kit/search";
import { Avatar } from "../ui/avatar";

export const dynamic = "force-dynamic";
const PAGE = 24;
const IC = { job: "M4 8h16v11H4zM9 8V5h6v3M4 13h16", mail: "M4 6h16v12H4zM4 7l8 6 8-6", phone: "M6 4h3l1.5 4-2 1.5a11 11 0 0 0 5 5L15 12.5l4 1.5v3a2 2 0 0 1-2 2A13 13 0 0 1 4 6a2 2 0 0 1 2-2z", cal: "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4" };
const I = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export default async function HrHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const departments = await orNotFound(listDepartments(s));
  // Expiry dates are private: only people who keep everyone's private details (HR) get this filter.
  const seesPapers = await userCan(s, "hr.private", "create");
  const plans = (await userCan(s, "hr.plan", "read")) ? await listPlans(s, true).catch(() => []) : [];
  const spec: SearchSpec = {
    filters: [
      { key: "state:active", label: t("Working here"), group: "state" }, { key: "state:left", label: t("Left"), group: "state" },
      { key: "presence:present", label: t("At work now"), group: "presence" }, { key: "presence:leave", label: t("On time off today"), group: "presence" }, { key: "presence:absent", label: t("Not in"), group: "presence" },
      ...(seesPapers ? [{ key: "papers:expiring", label: t("Papers expiring within 60 days"), group: "papers" }] : []),
      ...departments.map((d) => ({ key: `dept:${d.id}`, label: d.name, group: "dept" })),
    ],
    fields: [{ key: "name", label: t("Employee") }, { key: "manager", label: t("Manager") }, { key: "department", label: t("Department") }, { key: "job", label: t("Job position") }, { key: "skill", label: t("Skill") }, { key: "tag", label: t("Tag") }],
    groupBy: [{ key: "department", label: t("Department") }, { key: "manager", label: t("Manager") }, { key: "job", label: t("Job position") }, { key: "type", label: t("Employee type") }, { key: "location", label: t("Work location") }, { key: "hired", label: t("Start year") }],
    views: ["kanban", "list"],
    defaults: ["state:active"],
  };
  const state = parseSearch(spec, raw);
  const dept = state.filters.find((f) => f.startsWith("dept:"))?.slice(5);
  const states = filterValues(state, "state") as ("active" | "left")[];
  const grouped = !!state.groupBy;
  const [{ rows, total }, out, toDecide, me, canAdd, heads] = await Promise.all([
    orNotFound(listEmployees(s, {
      q: state.q, states, departmentId: dept, presence: filterValues(state, "presence") as ("present" | "leave" | "absent")[], papersExpiring: filterValues(state, "papers").length > 0,
      names: termValues(state, "name"), managers: termValues(state, "manager"), departments: termValues(state, "department"), jobs: termValues(state, "job"), skills: termValues(state, "skill"), tags: termValues(state, "tag"),
      page: grouped ? 1 : state.page, pageSize: grouped ? 200 : PAGE,
    })),
    whoIsOut(s).catch(() => []),
    listLeave(s, { toDecide: true, pageSize: 1 }).catch(() => ({ total: 0 })),
    myEmployee(s).catch(() => null),
    userCan(s, "hr.employee", "create"),
    departmentHeadcount(s, states.length === 1 ? states[0]! : "active").catch(() => []),
  ]);
  const base = "/hr";
  const withDept = (id?: string) => searchHref(base, state, { filters: [...state.filters.filter((f) => !f.startsWith("dept:")), ...(id ? [`dept:${id}`] : [])] });
  const everyone = heads.reduce((a, h) => a + h.n, 0);
  const none = heads.find((h) => h.department_id === null)?.n ?? 0;
  const groupOf = (e: (typeof rows)[number]): string => {
    switch (state.groupBy) {
      case "department": return e.department_name ?? t("No department");
      case "manager": return e.manager_name ?? t("No manager");
      case "job": return e.job_name ?? e.job_title ?? t("No job position");
      case "type": return e.type_name ?? t("No employee type");
      case "location": return e.work_location_name ?? t("No work location");
      case "hired": return e.hire_date?.slice(0, 4) ?? t("No start date");
      default: return "";
    }
  };
  const groups = grouped ? [...new Set(rows.map(groupOf))].sort((a, b) => a.localeCompare(b)).map((g) => ({ name: g, rows: rows.filter((e) => groupOf(e) === g) })) : [{ name: "", rows }];
  const presenceLabel = (e: (typeof rows)[number]) => (e.presence === "present" ? t("At work") : e.presence === "leave" ? (e.leave_type_name ? t("On time off: {type}", { type: e.leave_type_name }) : t("On time off")) : t("Not in"));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Employees") }]} actions={canAdd && <Link className="btn" href="/hr/employees/new">{t("New employee")}</Link>}
        search={{ base, spec, state, placeholder: t("Search by name, job or email") }} pager={grouped ? undefined : { base, state, total, pageSize: PAGE }} views={{ base, spec, state, extra: [{ href: "/hr/org", label: t("Organisation chart"), path: "M10 3v4M10 7H4v3M10 7h6v3M4 10v2M16 10v2M2.500 12h3v4h-3zM14.500 12h3v4h-3z" }] }} />
      <ListBanner tiles={[
        { label: t("Out today"), count: out.length, href: "/hr/leave", tone: "info" },
        { label: t("Waiting for my decision"), count: toDecide.total, href: "/hr/leave/requests", tone: "warn" },
        ...(me ? [{ label: t("My time off"), count: 0, href: "/hr/leave", tone: "ok" as const }] : []),
      ]} />
      {out.length > 0 && <p className="muted">{t("Out today: {names}", { names: out.map((o) => `${o.employee_name} (${o.type_name})`).join(", ") })}</p>}
      <div className="split">
        <aside className="split-side" aria-label={t("Filters")}>
          <h4>{t("Department")}</h4>
          <Link href={withDept()} className={dept ? "" : "on"}>{t("All")}<i>{everyone}</i></Link>
          {departments.map((d) => <Link key={d.id} href={withDept(d.id)} className={dept === d.id ? "on" : ""}>{d.name}<i>{heads.find((h) => h.department_id === d.id)?.n ?? 0}</i></Link>)}
          {none > 0 && <span className="muted" style={{ padding: "6px 10px", fontSize: "0.8125rem" }}>{t("No department")} · {none}</span>}
        </aside>
        <div>
      {state.view === "kanban" ? groups.map((g) => (
        <section key={g.name || "all"}>
        {grouped && <h3 className="group-h">{g.name} <span className="muted">({g.rows.length})</span></h3>}
        <div className="people">
          {g.rows.map((e) => (
            <Link key={e.id} href={`/hr/employees/${e.id}`} className="pcard">
              <div className="pcard-pic"><Avatar name={e.name} photo={e.photo} fill /></div>
              <div className="pcard-body">
                <h3><span>{e.name}</span>{e.state === "active" && <span className={`presence ${e.presence}`} title={presenceLabel(e)} aria-label={presenceLabel(e)} />}</h3>
                <p className="pline"><I d={IC.job} />{e.job_title ?? e.job_name ?? "—"}</p>
                {e.work_email && <p className="pline"><I d={IC.mail} />{e.work_email}</p>}
                {(e.work_phone || e.work_mobile) && <p className="pline"><I d={IC.phone} />{e.work_phone ?? e.work_mobile}</p>}
                {e.hire_date && <p className="pline"><I d={IC.cal} />{t("Since {date}", { date: e.hire_date })}</p>}
                {e.public_birthday && <p className="pline"><I d={IC.cal} />{t("Birthday {date}", { date: e.public_birthday })}</p>}
                {e.tags.length > 0 && <div className="pcard-tags">{e.tags.map((x) => <span className="tag" key={x}>{x}</span>)}</div>}
                <div className="pcard-foot"><span className={`pill ${e.state === "active" ? "ok" : ""}`}>{e.state === "active" ? t("Working here") : t("Left")}</span></div>
              </div>
            </Link>
          ))}
        </div>
        </section>
      )) : (
        <Selectable ids={rows.map((e) => e.id)} actions={plans.map((p) => ({ label: t("Launch: {plan}", { plan: p.name }), run: launchPlanBulk.bind(null, p.id) }))}>
        <div className="scroll"><table className="data people-table">
          <thead><tr><AllCheck /><th>{t("Name")}</th><th>{t("Work phone")}</th><th>{t("Department")}</th><th>{t("Job")}</th><th>{t("Manager")}</th></tr></thead>
          <tbody>
            {groups.flatMap((g) => [
              ...(grouped ? [<tr className="ghead" key={`g-${g.name}`}><td colSpan={6}>{g.name} ({g.rows.length})</td></tr>] : []),
              ...g.rows.map((e) => (
              <tr key={e.id} data-id={e.id}>
                <RowCheck id={e.id} />
                <td><Link href={`/hr/employees/${e.id}`} className="app-row"><Avatar name={e.name} photo={e.photo} size={28} /><span>{e.name}{e.state === "left" ? <span className="badge" style={{ marginLeft: 6 }}>{t("Left")}</span> : <span className={`presence ${e.presence}`} style={{ marginLeft: 8 }} title={presenceLabel(e)} aria-label={presenceLabel(e)} />}</span></Link></td>
                <td>{e.work_phone ?? e.work_mobile ?? ""}</td>
                <td>{e.department_name ?? ""}</td>
                <td>{e.job_title ?? e.job_name ?? ""}</td>
                <td>{e.manager_name ? <span className="app-row"><Avatar name={e.manager_name} photo={e.manager_photo} size={24} />{e.manager_name}</span> : ""}</td>
              </tr>
            ))])}
          </tbody>
        </table></div>
        </Selectable>
      )}
      {grouped && total > rows.length && <p className="muted">{t("Showing the first {n} of {total}. Narrow the search to see the rest.", { n: rows.length, total })}</p>}
      {rows.length === 0 && (
        <div className="empty-teach">
          <h3>{state.filters.length || state.q || Object.keys(state.terms).length ? t("Nobody matches this search.") : t("Add your first employee")}</h3>
          <p className="muted">{t("Employees hold each person's job, manager, contact details and papers, and they are what time off, attendance and payroll work from.")}</p>
          {canAdd && <Link className="btn" href="/hr/employees/new">{t("New employee")}</Link>}
        </div>
      )}
        </div>
      </div>
    </main>
  );
}
