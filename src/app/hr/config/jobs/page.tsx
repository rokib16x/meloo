import { listDepartments, listEmployees, listJobs } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../../ui/can";
import { saveJobAction, deleteJobFormAction } from "../../actions";
import { ConfigList } from "../config-list";

export const dynamic = "force-dynamic";

export default async function JobPositions() {
  const s = await requireSession();
  const t = await getT();
  const [jobs, departments, people, canEdit] = await orNotFound(Promise.all([listJobs(s), listDepartments(s), listEmployees(s, { state: "active", pageSize: 200 }), userCan(s, "hr.job", "create")]));
  const dept = (id: string | null) => departments.find((d) => d.id === id)?.full_name ?? "—";
  const fields = (j?: { name: string; department_id: string | null; description: string | null }) => (
    <>
      <label>{t("Title")}<input name="name" required defaultValue={j?.name ?? ""} /></label>
      <label>{t("Department")}<select name="departmentId" defaultValue={j?.department_id ?? ""}><option value="">—</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></label>
      <label>{t("Description")}<textarea name="description" rows={2} maxLength={1000} defaultValue={j?.description ?? ""} /></label>
    </>
  );
  return (
    <ConfigList
      title={t("Job positions")} columns={[t("Title"), t("Department"), t("Description")]} canEdit={canEdit}
      rows={jobs.map((j) => ({ id: j.id, cells: [<b key="n">{j.name}</b>, dept(j.department_id), <span key="d" className="muted">{j.description ?? ""}</span>], editFields: fields(j), people: people.rows.filter((p) => p.job_id === j.id).length }))}
      saveAction={saveJobAction} deleteAction={deleteJobFormAction} addFields={fields()} addLabel={t("Add a job")}
    />
  );
}
