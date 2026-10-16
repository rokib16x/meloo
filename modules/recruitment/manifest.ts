import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  let seq = 10;
  for (const [name, hired] of [["New", false], ["Qualified", false], ["Interview", false], ["Offer", false], ["Hired", true]] as const) {
    await tx.query("INSERT INTO rec_stage (tenant_id, name, seq, is_hired) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [tenantId, name, seq, hired]);
    seq += 10;
  }
}

export default defineModule({
  name: "recruitment",
  version: "0.2.0",
  label: "Recruitment",
  category: "People",
  application: true,
  depends: ["hr"],
  entities: { "recruitment.opening": { table: "rec_opening", shared: true }, "recruitment.applicant": { table: "rec_applicant", shared: true }, "recruitment.stage": { table: "rec_stage", shared: true } },
  ownedTables: ["rec_interview", "rec_applicant", "rec_opening", "rec_stage"],
  groups: [
    { key: "recruitment.reader", label: "Recruitment: Read only", implies: ["base.user"] },
    { key: "recruitment.user", label: "Recruitment: Recruiter (applicants)", implies: ["recruitment.reader"] },
    { key: "recruitment.manager", label: "Recruitment: Manager (openings, stages, hiring)", implies: ["recruitment.user", "hr.officer"] },
  ],
  acl: [
    ...["recruitment.opening", "recruitment.applicant", "recruitment.stage"].map((entity) => ({ group: "recruitment.reader", entity, read: true })),
    { group: "recruitment.user", entity: "recruitment.applicant", read: true, write: true, create: true },
    { group: "recruitment.manager", entity: "recruitment.applicant", read: true, write: true, create: true, delete: true, actions: ["hire", "export"] },
    ...["recruitment.opening", "recruitment.stage"].map((entity) => ({ group: "recruitment.manager", entity, read: true, write: true, create: true, delete: true })),
  ],
  menus: [{ key: "recruitment.root", label: "Recruitment", route: "/recruitment", groups: ["recruitment.reader"], sequence: 28 }],
  roles: [
    { name: "Recruitment Reader", groups: ["recruitment.reader"] },
    { name: "Recruiter", groups: ["recruitment.user"] },
    { name: "Recruitment Manager", groups: ["recruitment.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
