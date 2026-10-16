import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  for (const name of ["Travel", "Meals", "Fuel", "Supplies", "Phone and internet", "Other"]) {
    await tx.query("INSERT INTO expense_category (tenant_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING", [tenantId, name]);
  }
}

export default defineModule({
  name: "expenses",
  version: "0.1.0",
  label: "Expenses",
  category: "People",
  application: true,
  depends: ["hr"],
  entities: { "expenses.expense": { table: "expense", shared: true }, "expenses.category": { table: "expense_category", shared: true } },
  ownedTables: ["expense", "expense_category"],
  groups: [
    { key: "expenses.user", label: "Expenses: Employee (own claims)", implies: ["hr.user"] },
    { key: "expenses.approver", label: "Expenses: Team lead (decides claims sent to them)", implies: ["expenses.user", "hr.approver"] },
    { key: "expenses.officer", label: "Expenses: Officer (all claims, pays them back)", implies: ["expenses.approver"] },
  ],
  acl: [
    { group: "expenses.user", entity: "expenses.category", read: true },
    { group: "expenses.user", entity: "expenses.expense", read: true, create: true, write: true, delete: true },
    { group: "expenses.approver", entity: "expenses.expense", read: true, write: true, create: true, actions: ["approve"] },
    { group: "expenses.officer", entity: "expenses.expense", read: true, write: true, create: true, delete: true, actions: ["approve", "pay", "export"] },
    { group: "expenses.officer", entity: "expenses.category", read: true, write: true, create: true, delete: true },
  ],
  rules: [
    { name: "People see their own claims", entity: "expenses.expense", group: "expenses.user", predicate: { all: [{ field: "user_id", op: "eq", value: "$user.id" }] } },
    { name: "Team leads see the claims sent to them", entity: "expenses.expense", group: "expenses.approver", predicate: { all: [{ field: "approver_id", op: "eq", value: "$user.id" }] } },
    { name: "Officers see all claims", entity: "expenses.expense", group: "expenses.officer", predicate: { all: [] } },
  ],
  menus: [{ key: "expenses.root", label: "Expenses", route: "/expenses", groups: ["expenses.user"], sequence: 28 }],
  roles: [
    { name: "Expenses Employee", groups: ["expenses.user"] },
    { name: "Expenses Approver", groups: ["expenses.approver"] },
    { name: "Expenses Officer", groups: ["expenses.officer"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
