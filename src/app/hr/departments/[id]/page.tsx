import Link from "next/link";
import { notFound } from "next/navigation";
import { departmentHeadcount, listDepartments, listEmployees, listJobs, type Department } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../../ui/can";
import { Avatar } from "../../../ui/avatar";
import { Form } from "../../../ui/form";
import { Chatter } from "../../../ui/kit/chatter";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { deleteDepartmentFormAction, saveDepartmentAction } from "../../actions";
import { DEPT_COLORS } from "../colors";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function DepartmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const [all, jobs, heads, people, canEdit] = await orNotFound(Promise.all([listDepartments(s), listJobs(s), departmentHeadcount(s), listEmployees(s, { state: "active", pageSize: 200 }), userCan(s, "hr.department", "write")]));
  const dept = all.find((d) => d.id === id) ?? notFound();
  const headOf = (x: string) => heads.find((h) => h.department_id === x)?.n ?? 0;
  const kids = (x: string) => all.filter((d) => d.parent_id === x);
  // The branch this department belongs to, from its top department down, with each one's headcount including what is under it.
  const total = (x: string): number => headOf(x) + kids(x).reduce((a, k) => a + total(k.id), 0);
  let top: Department = dept;
  for (let i = 0; i < 20 && top.parent_id; i++) top = all.find((d) => d.id === top.parent_id) ?? top;
  const tree = (d: Department, depth: number): React.ReactNode => (
    <li key={d.id}>
      <Link href={`/hr/departments/${d.id}`} className={d.id === id ? "on" : ""}><span>{d.name}</span><i>{total(d.id)}</i></Link>
      {kids(d.id).length > 0 && depth < 8 && <ul>{kids(d.id).map((k) => tree(k, depth + 1))}</ul>}
    </li>
  );
  const at = all.findIndex((d) => d.id === id);
  const myJobs = jobs.filter((j) => j.department_id === id);
  const managers = people.rows.map((p) => ({ id: p.id, name: p.name }));
  const parents = all.filter((d) => d.id !== id);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Departments"), href: "/hr/departments" }, { label: dept.full_name }]}
        record={{ index: at + 1, total: all.length, prev: at > 0 ? `/hr/departments/${all[at - 1]!.id}` : undefined, next: at < all.length - 1 ? `/hr/departments/${all[at + 1]!.id}` : undefined }}>
        <div className="rec-head no-print"><div className="toolbar">
          {canEdit && <RowMenu><Form action={deleteDepartmentFormAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={id} /></Form></RowMenu>}
        </div></div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("Employees"), count: headOf(id), href: `/hr?f=dept%3A${id}` }, { label: t("Job positions"), count: myJobs.length, href: "/hr/setup#jobs" }]} />
      <div className="rec">
        <div>
          <div className="card deptform">
            <Form action={saveDepartmentAction} submit={t("Save")}>
              <input type="hidden" name="id" value={id} />
              <input className="profile-name deptform-name" name="name" required defaultValue={dept.name} aria-label={t("Name")} disabled={!canEdit} />
              <div className="panel-cols">
                <div>
                  <label className="pf">{t("Manager")}<select name="managerId" defaultValue={dept.manager_id ?? ""} disabled={!canEdit}><option value="">—</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
                  <label className="pf">{t("Parent department")}<select name="parentId" defaultValue={dept.parent_id ?? ""} disabled={!canEdit}><option value="">—</option>{parents.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></label>
                  <div className="pf">{t("Colour")}
                    <span className="swatches" role="radiogroup" aria-label={t("Colour")}>
                      {DEPT_COLORS.map((c, i) => <label key={i} className="swatch" style={{ background: c }}><input type="radio" name="color" value={i} defaultChecked={dept.color === i} disabled={!canEdit} /><span /></label>)}
                    </span>
                  </div>
                </div>
                <div>
                  <h3 className="panel-h">{t("Department organisation")}</h3>
                  <ul className="dtree">{tree(top, 0)}</ul>
                </div>
              </div>
            </Form>
          </div>
          {dept.manager_name && <p className="deptcard-line" style={{ marginTop: 12 }}><Avatar name={dept.manager_name} photo={dept.manager_photo} size={24} />{t("Managed by {name}", { name: dept.manager_name })}</p>}
        </div>
        <Chatter session={s} entity="hr.department" recordId={id} />
      </div>
    </main>
  );
}
