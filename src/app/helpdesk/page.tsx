import { teamStats, listTickets } from "@modules/helpdesk/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import Link from "next/link";
import { ControlPanel } from "../ui/kit/control-panel";
import { DashboardCard, DashboardGrid, KpiStrip } from "../ui/kit/dashboard";

export const dynamic = "force-dynamic";

export default async function HelpdeskHome() {
  const s = await requireSession();
  const t = await getT();
  const [stats, mine, canAdd] = await orNotFound(Promise.all([teamStats(s), listTickets(s, { mine: true, open: true, pageSize: 1 }), userCan(s, "helpdesk.ticket", "create")]));
  const sum = (k: "open" | "urgent" | "unassigned" | "failing") => stats.reduce((n, x) => n + x[k], 0);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Helpdesk") }]} actions={canAdd && <Link className="btn" href="/helpdesk/tickets/new">{t("New ticket")}</Link>} />
      <KpiStrip items={[
        { label: t("Open tickets"), value: String(sum("open")), href: "/helpdesk/tickets?f=open" },
        { label: t("Mine"), value: String(mine.total), href: "/helpdesk/tickets?f=mine%2Copen" },
        { label: t("Unassigned"), value: String(sum("unassigned")), href: "/helpdesk/tickets?f=unassigned", tone: sum("unassigned") ? "warn" : undefined },
        { label: t("Failing their promise"), value: String(sum("failing")), href: "/helpdesk/tickets?f=sla", tone: sum("failing") ? "bad" : undefined },
      ]} />
      <DashboardGrid>
        {stats.map((x) => (
          <DashboardCard key={x.team_id} title={x.team_name} primary={{ label: t("Open tickets"), href: `/helpdesk/tickets?team=${x.team_id}&f=open` }}
            figures={[
              { label: t("{n} urgent", { n: x.urgent }), value: "", href: `/helpdesk/tickets?team=${x.team_id}&f=urgent%2Copen`, tone: x.urgent ? "bad" : undefined },
              { label: t("{n} unassigned", { n: x.unassigned }), value: "", href: `/helpdesk/tickets?team=${x.team_id}&f=unassigned` },
              { label: t("{n} failing", { n: x.failing }), value: "", href: `/helpdesk/tickets?team=${x.team_id}&f=sla`, tone: x.failing ? "bad" : undefined },
              { label: t("Average first answer (30 days)"), value: x.avg_first_response_hours ? `${x.avg_first_response_hours} h` : "—" },
              { label: t("Promises kept (30 days)"), value: x.sla_hit_rate ? `${x.sla_hit_rate}%` : "—" },
            ]} />
        ))}
        {stats.length === 0 && <p className="muted">{t("No team yet.")}</p>}
      </DashboardGrid>
    </main>
  );
}
