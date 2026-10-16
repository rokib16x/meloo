import { listLostReasons, listOwners, listStages, listTags, listTeams } from "@modules/crm/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { LeadForm } from "../lead-form";
import { createLeadAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewLead({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const s = await requireSession();
  const t = await getT();
  const sp = await searchParams;
  const [owners, teams, tags, { rows: contacts }, stages] = await orNotFound(Promise.all([listOwners(s), listTeams(s), listTags(s), listParties(s, { pageSize: 200 }), listStages(s)]));
  void stages; void listLostReasons;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Pipeline"), href: "/crm" }, { label: t("New") }]} />
      <div className="card"><LeadForm action={createLeadAction} owners={owners} teams={teams} tags={tags} contacts={contacts.map((c) => ({ id: c.id, name: c.name }))} defaultKind={sp.kind === "opportunity" ? "opportunity" : "lead"} submit={t("Create")} /></div>
    </main>
  );
}
