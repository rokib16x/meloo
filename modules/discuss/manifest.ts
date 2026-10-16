import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "discuss",
  version: "0.1.0",
  label: "Discuss",
  category: "Productivity",
  application: true,
  depends: ["base"],
  entities: { "discuss.channel": { table: "disc_channel", shared: true }, "discuss.message": { table: "disc_message", shared: true } },
  ownedTables: ["disc_message", "disc_member", "disc_channel"],
  groups: [
    { key: "discuss.user", label: "Discuss: Member (chat and join channels)", implies: ["base.user"] },
    { key: "discuss.manager", label: "Discuss: Manager (remove any channel or message)", implies: ["discuss.user"] },
  ],
  acl: [
    { group: "discuss.user", entity: "discuss.channel", read: true, write: true, create: true },
    { group: "discuss.user", entity: "discuss.message", read: true, create: true },
    { group: "discuss.manager", entity: "discuss.channel", read: true, write: true, create: true, delete: true, actions: ["moderate"] },
    { group: "discuss.manager", entity: "discuss.message", read: true, create: true, delete: true },
  ],
  menus: [{ key: "discuss.root", label: "Discuss", route: "/discuss", groups: ["discuss.user"], sequence: 18 }],
  roles: [
    { name: "Discuss Member", groups: ["discuss.user"] },
    { name: "Discuss Manager", groups: ["discuss.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedGeneral(tx, tenantId);
  },
});

/** Every company starts with a "General" channel for everyone (people join it from the list). */
async function seedGeneral(tx: Tx, tenantId: string): Promise<void> {
  const owner = (await tx.query("SELECT id FROM app_user WHERE is_active ORDER BY created_at, id LIMIT 1")).rows[0]?.id as string | undefined;
  if (!owner) return;
  await tx.query("INSERT INTO disc_channel (tenant_id, kind, name, created_by) VALUES ($1,'channel','General',$2) ON CONFLICT DO NOTHING", [tenantId, owner]);
}
