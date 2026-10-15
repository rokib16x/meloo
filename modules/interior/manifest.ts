import { defineModule } from "@/platform/modules/define";

/** Interior fit-out: projects, quotations broken into phases, the project that follows an accepted quotation, site costs, and payment installments. */
export default defineModule({
  name: "interior",
  version: "0.1.0",
  label: "Interior projects",
  category: "Operations",
  application: true,
  depends: ["accounting", "contacts", "catalog"],
  entities: {
    "interior.project": { table: "int_project", outletColumn: "outlet_id" },
    "interior.quote": { table: "int_quote", outletColumn: "outlet_id" },
    "interior.cost": { table: "int_cost", outletColumn: "outlet_id" },
  },
  ownedTables: [],
  // Quotations, phases, installments and costs are the project's record; once they exist the app is disabled, not uninstalled.
  appendOnlyTables: ["int_cost", "int_installment", "int_phase", "int_quote_line", "int_quote_phase", "int_quote", "int_project"],
  groups: [
    { key: "interior.reader", label: "Interior: Read only", implies: ["contacts.reader", "catalog.user", "base.user"], scopable: true },
    { key: "interior.sales", label: "Interior: Sales (projects and quotations)", implies: ["interior.reader"], scopable: true },
    { key: "interior.site", label: "Interior: Site engineer (costs and phase progress)", implies: ["interior.reader"], scopable: true },
    { key: "interior.manager", label: "Interior: Project manager (accept quotations, installments, reverse costs)", implies: ["interior.sales", "interior.site"], scopable: true },
  ],
  acl: [
    { group: "interior.reader", entity: "interior.project", read: true },
    { group: "interior.reader", entity: "interior.quote", read: true },
    { group: "interior.reader", entity: "interior.cost", read: true },
    { group: "interior.sales", entity: "interior.project", read: true, write: true, create: true },
    { group: "interior.sales", entity: "interior.quote", read: true, write: true, create: true, actions: ["send"] },
    // progress = update how far a phase is; manage = move a project through its stages and invoice installments; accept = the client said yes; reverse = undo a cost.
    { group: "interior.site", entity: "interior.project", read: true, actions: ["progress"] },
    { group: "interior.site", entity: "interior.cost", read: true, create: true },
    { group: "interior.manager", entity: "interior.project", read: true, write: true, create: true, actions: ["manage", "progress"] },
    { group: "interior.manager", entity: "interior.quote", read: true, write: true, create: true, actions: ["send", "accept"] },
    { group: "interior.manager", entity: "interior.cost", read: true, create: true, actions: ["reverse"] },
  ],
  menus: [{ key: "interior.root", label: "Interior projects", route: "/interior", groups: ["interior.reader"], sequence: 14 }],
  roles: [
    { name: "Interior Reader", groups: ["interior.reader"] },
    { name: "Interior Sales", groups: ["interior.sales"] },
    { name: "Site Engineer", groups: ["interior.site"] },
    { name: "Project Manager", groups: ["interior.manager"] },
  ],
});
