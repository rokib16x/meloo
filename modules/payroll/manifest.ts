import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "payroll",
  version: "0.2.0",
  label: "Payroll",
  category: "People",
  application: true,
  depends: ["hr"],
  entities: {
    "payroll.component": { table: "pay_component", shared: true },
    "payroll.contract": { table: "pay_contract", shared: true },
    "payroll.run": { table: "pay_run", shared: true },
    "payroll.slip": { table: "pay_slip", shared: true },
    "payroll.adjustment": { table: "pay_adjustment", shared: true },
  },
  ownedTables: ["pay_slip_line", "pay_adjustment", "pay_slip", "pay_run", "pay_contract_line", "pay_contract", "pay_component"],
  appendOnlyTables: ["pay_run", "pay_slip", "pay_slip_line"],
  groups: [
    { key: "payroll.user", label: "Payroll: Employee (own payslips)", implies: ["hr.user"] },
    { key: "payroll.officer", label: "Payroll: Officer (contracts, components, prepare runs)", implies: ["payroll.user", "hr.officer"] },
    { key: "payroll.manager", label: "Payroll: Manager (confirm and pay runs)", implies: ["payroll.officer"] },
  ],
  acl: [
    { group: "payroll.user", entity: "payroll.slip", read: true },
    { group: "payroll.officer", entity: "payroll.slip", read: true, write: true, create: true, delete: true },
    ...["payroll.component", "payroll.contract", "payroll.run", "payroll.adjustment"].map((entity) => ({ group: "payroll.officer", entity, read: true, write: true, create: true, delete: true })),
    { group: "payroll.manager", entity: "payroll.run", read: true, write: true, create: true, delete: true, actions: ["confirm", "pay", "export"] },
  ],
  rules: [
    { name: "People see their own confirmed payslips", entity: "payroll.slip", group: "payroll.user", predicate: { all: [{ field: "user_id", op: "eq", value: "$user.id" }, { field: "status", op: "neq", value: "draft" }] } },
    // Group rules are OR-ed and an officer inherits the employee's, so officers need an explicit all-rows rule.
    { name: "Payroll officers see all payslips", entity: "payroll.slip", group: "payroll.officer", predicate: { all: [] } },
  ],
  menus: [{ key: "payroll.root", label: "Payroll", route: "/payroll", groups: ["payroll.user"], sequence: 29 }],
  roles: [
    { name: "Payroll Employee", groups: ["payroll.user"] },
    { name: "Payroll Officer", groups: ["payroll.officer"] },
    { name: "Payroll Manager", groups: ["payroll.manager"] },
  ],
});
