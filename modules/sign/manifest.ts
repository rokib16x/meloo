import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "sign",
  version: "0.1.0",
  label: "Sign",
  category: "Productivity",
  application: true,
  depends: ["documents"],
  entities: { "sign.request": { table: "sign_request", shared: true } },
  ownedTables: ["sign_signer", "sign_request"],
  groups: [
    { key: "sign.user", label: "Sign: Member (ask for signatures on documents they can see)", implies: ["documents.reader"] },
    { key: "sign.manager", label: "Sign: Manager (see every request, cancel, delete)", implies: ["sign.user"] },
  ],
  acl: [
    { group: "sign.user", entity: "sign.request", read: true, write: true, create: true },
    { group: "sign.manager", entity: "sign.request", read: true, write: true, create: true, delete: true },
  ],
  rules: [
    { name: "Members see the requests they made", entity: "sign.request", group: "sign.user", predicate: { all: [{ field: "created_by", op: "eq", value: "$user.id" }] } },
    { name: "Managers see every request", entity: "sign.request", group: "sign.manager", predicate: { all: [] } },
  ],
  menus: [{ key: "sign.root", label: "Sign", route: "/sign", groups: ["sign.user"], sequence: 54 }],
  roles: [
    { name: "Sign Member", groups: ["sign.user"] },
    { name: "Sign Manager", groups: ["sign.manager"] },
  ],
});
