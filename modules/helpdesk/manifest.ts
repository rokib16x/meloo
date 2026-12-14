import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  for (const [i, [name, closing]] of ([["New", false], ["In progress", false], ["On hold", false], ["Solved", true], ["Cancelled", true]] as const).entries()) {
    await tx.query("INSERT INTO helpdesk_stage (tenant_id, name, seq, is_closing) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [tenantId, name, (i + 1) * 10, closing]);
  }
  await tx.query("INSERT INTO helpdesk_team (tenant_id, name) VALUES ($1, 'Customer care') ON CONFLICT DO NOTHING", [tenantId]);
}

export default defineModule({
  name: "helpdesk",
  version: "0.5.0",
  label: "Helpdesk",
  category: "Services",
  application: true,
  depends: ["base", "contacts"],
  entities: {
    "helpdesk.ticket": { table: "helpdesk_ticket", shared: true },
    "helpdesk.team": { table: "helpdesk_team", shared: true },
    "helpdesk.stage": { table: "helpdesk_stage", shared: true },
    "helpdesk.sla": { table: "helpdesk_sla", shared: true },
    "helpdesk.canned": { table: "helpdesk_canned", shared: true },
  },
  ownedTables: ["helpdesk_hours", "helpdesk_calendar", "helpdesk_rating", "helpdesk_canned", "helpdesk_ticket", "helpdesk_sla", "helpdesk_team_member", "helpdesk_team", "helpdesk_stage"],
  groups: [
    { key: "helpdesk.reader", label: "Helpdesk: Read only", implies: ["base.user", "contacts.reader"], scopable: true },
    { key: "helpdesk.agent", label: "Helpdesk: Agent (work tickets)", implies: ["helpdesk.reader", "contacts.user"] },
    { key: "helpdesk.manager", label: "Helpdesk: Manager (teams, stages, service levels)", implies: ["helpdesk.agent"] },
  ],
  acl: [
    ...["helpdesk.ticket", "helpdesk.team", "helpdesk.stage", "helpdesk.sla", "helpdesk.canned"].map((entity) => ({ group: "helpdesk.reader", entity, read: true })),
    { group: "helpdesk.agent", entity: "helpdesk.ticket", read: true, write: true, create: true, actions: ["export", "merge"] },
    { group: "helpdesk.manager", entity: "helpdesk.ticket", read: true, write: true, create: true, delete: true, actions: ["export", "merge"] },
    ...["helpdesk.team", "helpdesk.stage", "helpdesk.sla", "helpdesk.canned"].map((entity) => ({ group: "helpdesk.manager", entity, read: true, write: true, create: true, delete: true })),
  ],
  menus: [{ key: "helpdesk.root", label: "Helpdesk", route: "/helpdesk", groups: ["helpdesk.reader"], sequence: 29 }],
  roles: [
    { name: "Helpdesk Reader", groups: ["helpdesk.reader"] },
    { name: "Helpdesk Agent", groups: ["helpdesk.agent"] },
    { name: "Helpdesk Manager", groups: ["helpdesk.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
