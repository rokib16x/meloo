import { listDepartments, listEmployees, listJobs } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { EmployeeForm } from "../../employee-form";
import { createEmployeeAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewEmployee() {
  const s = await requireSession();
  const t = await getT();
  const [departments, jobs, { rows }] = await orNotFound(Promise.all([listDepartments(s), listJobs(s), listEmployees(s, { state: "active", pageSize: 200 })]));
  const accounts = await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT u.id, u.name FROM app_user u WHERE u.is_active AND NOT EXISTS (SELECT 1 FROM hr_employee e WHERE e.user_id = u.id) ORDER BY u.name")).rows as { id: string; name: string }[]);
  return (
    <main style={{ maxWidth: 760 }}>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("New employee") }]} />
      <div className="card"><EmployeeForm action={createEmployeeAction} departments={departments} jobs={jobs} people={rows.map((r) => ({ id: r.id, name: r.name }))} accounts={accounts} submit={t("Create")} /></div>
    </main>
  );
}
