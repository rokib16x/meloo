import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

/** The usual pipeline and reasons, added when the app is installed. Safe to run twice. */
async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  for (const [i, [name, p]] of ([["New", 10], ["Qualified", 30], ["Proposal sent", 60], ["Negotiation", 80]] as const).entries()) {
    await tx.query("INSERT INTO crm_stage (tenant_id, name, seq, probability) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [tenantId, name, (i + 1) * 10, p]);
  }
  for (const name of ["Too expensive", "Went with a competitor", "No budget", "No response", "Not a fit"]) {
    await tx.query("INSERT INTO crm_lost_reason (tenant_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING", [tenantId, name]);
  }
}

export default defineModule({
  name: "crm",
  version: "0.2.0",
  label: "CRM",
  category: "Sales",
  application: true,
  depends: ["base", "contacts"],
  entities: {
    "crm.lead": { table: "crm_lead", shared: true },
    "crm.stage": { table: "crm_stage", shared: true },
    "crm.lost_reason": { table: "crm_lost_reason", shared: true },
    "crm.tag": { table: "crm_tag", shared: true },
    "crm.team": { table: "crm_team", shared: true },
    "crm.score_rule": { table: "crm_score_rule", shared: true },
  },
  // Children first.
  ownedTables: ["crm_lead_tag", "crm_lead", "crm_team_member", "crm_score_rule", "crm_team", "crm_tag", "crm_lost_reason", "crm_stage"],
  groups: [
    { key: "crm.reader", label: "CRM: Read only", implies: ["base.user", "contacts.reader"], scopable: true },
    { key: "crm.user", label: "CRM: Salesperson (add and work leads)", implies: ["crm.reader", "contacts.user"] },
    { key: "crm.manager", label: "CRM: Manager (delete, pipeline setup)", implies: ["crm.user"] },
  ],
  acl: [
    ...["crm.lead", "crm.stage", "crm.lost_reason", "crm.tag", "crm.team", "crm.score_rule"].map((entity) => ({ group: "crm.reader", entity, read: true })),
    { group: "crm.user", entity: "crm.lead", read: true, write: true, create: true, actions: ["export", "merge"] },
    { group: "crm.user", entity: "crm.tag", read: true, write: true, create: true },
    { group: "crm.manager", entity: "crm.lead", read: true, write: true, create: true, delete: true, actions: ["export", "merge"] },
    ...["crm.stage", "crm.lost_reason", "crm.tag", "crm.team", "crm.score_rule"].map((entity) => ({ group: "crm.manager", entity, read: true, write: true, create: true, delete: true })),
  ],
  menus: [{ key: "crm.root", label: "CRM", route: "/crm", groups: ["crm.reader"], sequence: 25 }],
  roles: [
    { name: "CRM Reader", groups: ["crm.reader"] },
    { name: "Salesperson (CRM)", groups: ["crm.user"] },
    { name: "CRM Manager", groups: ["crm.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
