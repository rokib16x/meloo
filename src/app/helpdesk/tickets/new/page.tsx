import { listAgents, listTeams } from "@modules/helpdesk/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { TicketForm } from "../../ticket-form";
import { createTicketAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewTicket() {
  const s = await requireSession();
  const t = await getT();
  const [teams, agents, { rows }] = await orNotFound(Promise.all([listTeams(s), listAgents(s), listParties(s, { pageSize: 300 })]));
  return (
    <main style={{ maxWidth: 720 }}>
      <ControlPanel crumbs={[{ label: t("Helpdesk"), href: "/helpdesk" }, { label: t("New ticket") }]} />
      <div className="card"><TicketForm action={createTicketAction} teams={teams} agents={agents} customers={rows.map((c) => ({ id: c.id, name: c.name }))} submit={t("Create ticket")} /></div>
    </main>
  );
}
