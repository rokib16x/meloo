import Link from "next/link";
import { departmentHeadcount, listDepartments, listEmployees, listJobs, listLeave, whoIsOut } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Avatar } from "../../ui/avatar";
import { Form } from "../../ui/form";
import { deleteDepartmentFormAction, saveDepartmentAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { DEPT_COLORS } from "./colors";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";


export default async function Departments({ searchParams }: { searchParams: Promise<{ q?: string; view?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [all, jobs, heads, canEdit, people] = await orNotFound(Promise.all([listDepartments(s), listJobs(s), departmentHeadcount(s), userCan(s, "hr.department", "create"), listEmployees(s, { state: "active", pageSize: 200 })]));
  const [out, toDecide] = await Promise.all([whoIsOut(s).catch(() => []), listLeave(s, { toDecide: true, pageSize: 200 }).catch(() => ({ rows: [] as { department_name: string | null }[] }))]);
  const q = (sp.q ?? "").trim().toLowerCase();
  const departments = all.filter((d) => !q || `${d.name} ${d.manager_name ?? ""}`.toLowerCase().includes(q));
  const list = sp.view === "list";
  const deptOf = new Map(people.rows.map((p) => [p.id, p.department_id]));
  const headOf = (id: string) => heads.find((h) => h.department_id === id)?.n ?? 0;
  const outOf = (id: string) => out.filter((o) => deptOf.get(o.employee_id) === id).length;
  const pendingOf = (name: string) => toDecide.rows.filter((r) => r.department_name === name).length;
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: sp.q, view: sp.view, ...patch })) if (v) p.set(k, v);
    return p.toString() ? `/hr/departments?${p}` : "/hr/departments";
  };
  const managers = people.rows.map((p) => ({ id: p.id, name: p.name }));
  return (
    <main>
      <div className="cpanel">
        <div className="cp-left">
          <nav className="cp-crumbs"><ControlPanel crumbs={[{ label: t("Departments") }]} /></nav>
          <div className="cp-actions"><span id="cp-new" className="cp-new" /></div>
        </div>
        <div className="cp-mid">
          <form action="/hr/departments" className="sbar-field" role="search">
            {sp.view && <input type="hidden" name="view" value={sp.view} />}
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search departments")} aria-label={t("Search departments")} />
          </form>
        </div>
        <div className="cp-right">
          <span className="pager"><span>{t("{n} departments", { n: departments.length })}</span></span>
          <span className="views">
            <Link href={link({ view: undefined })} className={list ? "" : "on"} aria-label={t("Cards")} title={t("Cards")}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 4h6v5H3zM11 4h6v5h-6zM3 11h6v5H3zM11 11h6v5h-6z" /></svg></Link>
            <Link href={link({ view: "list" })} className={list ? "on" : ""} aria-label={t("List")} title={t("List")}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 5h14M3 10h14M3 15h14" /></svg></Link>
          </span>
        </div>
      </div>
      {departments.length === 0 && <p className="muted">{t("No departments yet.")}</p>}
      {list ? (
        departments.length > 0 && (
          <table className="data">
            <thead><tr><th>{t("Department")}</th><th>{t("Manager")}</th><th className="num">{t("Employees")}</th><th className="num">{t("Job positions")}</th><th className="num">{t("Out today")}</th></tr></thead>
            <tbody>{departments.map((d) => (
              <tr key={d.id}>
                <td><Link href={`/hr/departments/${d.id}`}>{d.full_name}</Link></td>
                <td>{d.manager_name ? <span className="app-row"><Avatar name={d.manager_name} photo={d.manager_photo} size={22} />{d.manager_name}</span> : "—"}</td>
                <td className="num">{headOf(d.id)}</td><td className="num">{jobs.filter((j) => j.department_id === d.id).length}</td><td className="num">{outOf(d.id)}</td>
              </tr>
            ))}</tbody>
          </table>
        )
      ) : (
        <div className="deptgrid">
          {departments.map((d) => {
            const n = headOf(d.id);
            const away = outOf(d.id);
            const pending = pendingOf(d.name);
            return (
              <article className="deptcard" key={d.id} style={{ borderLeftColor: DEPT_COLORS[d.color] }}>
                <h3><Link href={`/hr/departments/${d.id}`}>{d.name}</Link></h3>
                {d.manager_name ? <p className="deptcard-line"><Avatar name={d.manager_name} photo={d.manager_photo} size={22} />{d.manager_name}</p> : <p className="deptcard-line muted">{t("No manager")}</p>}
                <div className="deptcard-row">
                  <Link className="btn small" href={`/hr?f=dept%3A${d.id}`}>{t("{n} employees", { n })}</Link>
                  <span className="deptcard-links">
                    {pending > 0 && <Link href="/hr/leave/requests">{t("{n} time off requests", { n: pending })}</Link>}
                    {jobs.filter((j) => j.department_id === d.id).length > 0 && <Link href="/hr/setup#jobs">{t("{n} job positions", { n: jobs.filter((j) => j.department_id === d.id).length })}</Link>}
                  </span>
                </div>
                {n > 0 && (
                  <div className="deptcard-absence">
                    <span>{t("Absence")}</span>
                    <progress value={away} max={n} />
                    <span>{away}/{n}</span>
                  </div>
                )}
                {canEdit && (
                  <div className="deptcard-menu">
                    <RowMenu>
                      <Link href={`/hr/departments/${d.id}`} role="menuitem">{t("Edit")}</Link>
                      <Form action={deleteDepartmentFormAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={d.id} /></Form>
                    </RowMenu>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {canEdit && <AddDialog title={t("Add a department")} trigger={t("New")}><Form action={saveDepartmentAction} submit={t("Add a department")}>
            <label>{t("Name")}<input name="name" required /></label>
            <label>{t("Manager")}<select name="managerId" defaultValue=""><option value="">—</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          </Form></AddDialog>}
    </main>
  );
}
