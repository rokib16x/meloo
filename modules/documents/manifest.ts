import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  await tx.query("INSERT INTO doc_setting (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING", [tenantId]);
}

export default defineModule({
  name: "documents",
  version: "0.2.0",
  label: "Documents",
  category: "Productivity",
  application: true,
  depends: ["base"],
  entities: { "documents.document": { table: "doc_document", shared: true }, "documents.folder": { table: "doc_folder", shared: true } },
  ownedTables: ["doc_share", "doc_document", "doc_folder", "doc_setting"],
  groups: [
    { key: "documents.reader", label: "Documents: Read only", implies: ["base.user"] },
    { key: "documents.user", label: "Documents: User (add, change, trash)", implies: ["documents.reader"] },
    { key: "documents.manager", label: "Documents: Manager (folders, empty the trash, settings)", implies: ["documents.user"] },
  ],
  acl: [
    { group: "documents.reader", entity: "documents.document", read: true },
    { group: "documents.reader", entity: "documents.folder", read: true },
    // share = give people outside the company a link to the current file.
    { group: "documents.user", entity: "documents.document", read: true, write: true, create: true, actions: ["share"] },
    { group: "documents.manager", entity: "documents.document", read: true, write: true, create: true, delete: true, actions: ["export", "share"] },
    { group: "documents.manager", entity: "documents.folder", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "documents.root", label: "Documents", route: "/documents", groups: ["documents.reader"], sequence: 40 }],
  roles: [
    { name: "Documents Reader", groups: ["documents.reader"] },
    { name: "Documents User", groups: ["documents.user"] },
    { name: "Documents Manager", groups: ["documents.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
