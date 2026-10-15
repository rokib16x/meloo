import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "assets",
  version: "0.1.0",
  label: "Fixed assets",
  category: "Finance",
  application: true,
  depends: ["accounting"],
  entities: { "assets.asset": { table: "asset", outletColumn: "outlet_id" } },
  ownedTables: [],
  appendOnlyTables: ["asset_depreciation", "asset"],
  groups: [
    { key: "assets.reader", label: "Assets: Read only", implies: ["accounting.reader"], scopable: true },
    { key: "assets.user", label: "Assets: Clerk (register assets)", implies: ["assets.reader"], scopable: true },
    { key: "assets.manager", label: "Assets: Manager (depreciate, dispose, book purchases)", implies: ["assets.user"], scopable: true },
  ],
  acl: [
    { group: "assets.reader", entity: "assets.asset", read: true },
    { group: "assets.user", entity: "assets.asset", read: true, create: true },
    // depreciate = book monthly depreciation; dispose = sell or scrap an asset; book_purchase = book the purchase entry.
    { group: "assets.manager", entity: "assets.asset", read: true, create: true, write: true, actions: ["depreciate", "dispose", "book_purchase"] },
  ],
  menus: [{ key: "assets.root", label: "Assets", route: "/assets", groups: ["assets.reader"], sequence: 65 }],
  roles: [
    { name: "Assets Reader", groups: ["assets.reader"] },
    { name: "Assets Clerk", groups: ["assets.user"] },
    { name: "Assets Manager", groups: ["assets.manager"] },
  ],
});
