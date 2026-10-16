import { listAssignees } from "@modules/projects/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { ProjectForm } from "../project-form";
import { createProjectAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewProject() {
  const s = await requireSession();
  const t = await getT();
  const [people, { rows }] = await orNotFound(Promise.all([listAssignees(s), listParties(s, { role: "customer", pageSize: 300 })]));
  return (
    <main style={{ maxWidth: 760 }}>
      <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: t("New project") }]} />
      <div className="card"><ProjectForm action={createProjectAction} customers={rows.map((c) => ({ id: c.id, name: c.name }))} people={people} submit={t("Create project")} /></div>
    </main>
  );
}
