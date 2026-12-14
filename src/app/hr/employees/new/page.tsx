import { employeeTypes, listDepartments, listEmployees, listJobs, listWorkLocations } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { ProfileShell } from "../../profile-shell";
import { ProfileHeader, ProfilePanels } from "../../profile-form";
import { createEmployeeAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewEmployee({ searchParams }: { searchParams: Promise<{ user?: string; name?: string; email?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [departments, jobs, { rows }] = await orNotFound(Promise.all([listDepartments(s), listJobs(s), listEmployees(s, { state: "active", pageSize: 200 })]));
  const accounts = await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT u.id, u.name FROM app_user u WHERE u.is_active AND NOT EXISTS (SELECT 1 FROM hr_employee e WHERE e.user_id = u.id) ORDER BY u.name")).rows as { id: string; name: string }[]);
  const [locations, types] = await Promise.all([listWorkLocations(s).catch(() => []), employeeTypes.list(s).catch(() => [])]);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Employees"), href: "/hr" }, { label: t("New") }]} />
      <ProfileShell action={createEmployeeAction} canEdit initialPhoto={null} name="" submit={t("Create")} tabs={[{ key: "work", label: t("Work") }, { key: "settings", label: t("Settings") }]} header={<ProfileHeader defaults={{ name: sp.name, email: sp.email }} />}>
        <ProfilePanels defaults={{ userId: sp.user }} departments={departments} jobs={jobs} people={rows.map((r) => ({ id: r.id, name: r.name }))} accounts={accounts} locations={locations} types={types} />
      </ProfileShell>
    </main>
  );
}
