import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  await tx.query("INSERT INTO web_setting (tenant_id, site_title) VALUES ($1, COALESCE((SELECT name FROM tenant WHERE id = $1), 'Our company')) ON CONFLICT DO NOTHING", [tenantId]);
}

export default defineModule({
  name: "website",
  version: "0.1.0",
  label: "Website",
  category: "Marketing",
  application: true,
  depends: ["base"],
  entities: { "website.page": { table: "web_page", shared: true }, "website.post": { table: "web_post", shared: true }, "website.message": { table: "web_message", shared: true } },
  ownedTables: ["web_message", "web_post", "web_page", "web_setting"],
  groups: [
    { key: "website.editor", label: "Website: Editor (pages, posts, messages)", implies: ["base.user"] },
    { key: "website.manager", label: "Website: Manager (switch the site on, delete)", implies: ["website.editor"] },
  ],
  acl: [
    { group: "website.editor", entity: "website.page", read: true, write: true, create: true },
    { group: "website.editor", entity: "website.post", read: true, write: true, create: true },
    { group: "website.editor", entity: "website.message", read: true, write: true },
    // live = switch the public site on or off, and change where messages go.
    { group: "website.manager", entity: "website.page", read: true, write: true, create: true, delete: true, actions: ["live"] },
    { group: "website.manager", entity: "website.post", read: true, write: true, create: true, delete: true },
    { group: "website.manager", entity: "website.message", read: true, write: true, delete: true },
  ],
  menus: [{ key: "website.root", label: "Website", route: "/website", groups: ["website.editor"], sequence: 50 }],
  roles: [
    { name: "Website Editor", groups: ["website.editor"] },
    { name: "Website Manager", groups: ["website.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
