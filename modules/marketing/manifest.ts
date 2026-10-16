import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "marketing",
  version: "0.1.0",
  label: "Email Marketing",
  category: "Marketing",
  application: true,
  depends: ["contacts"],
  entities: { "marketing.campaign": { table: "mm_campaign", shared: true }, "marketing.list": { table: "mm_list", shared: true } },
  ownedTables: ["mm_delivery", "mm_campaign", "mm_subscriber", "mm_list"],
  groups: [
    { key: "marketing.user", label: "Email Marketing: Member (lists, drafts, results)", implies: ["contacts.reader"] },
    { key: "marketing.manager", label: "Email Marketing: Manager (send campaigns, delete)", implies: ["marketing.user"] },
  ],
  acl: [
    { group: "marketing.user", entity: "marketing.list", read: true, write: true, create: true },
    { group: "marketing.user", entity: "marketing.campaign", read: true, write: true, create: true },
    // send = email a campaign to its list. It reaches people outside the company, so it is held apart.
    { group: "marketing.manager", entity: "marketing.list", read: true, write: true, create: true, delete: true },
    { group: "marketing.manager", entity: "marketing.campaign", read: true, write: true, create: true, delete: true, actions: ["send"] },
  ],
  menus: [{ key: "marketing.root", label: "Email Marketing", route: "/marketing", groups: ["marketing.user"], sequence: 51 }],
  roles: [
    { name: "Marketing Member", groups: ["marketing.user"] },
    { name: "Marketing Manager", groups: ["marketing.manager"] },
  ],
});
