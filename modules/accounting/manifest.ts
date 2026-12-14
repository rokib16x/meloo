import { defineModule } from "@/platform/modules/define";
import { DEFAULT_SETTINGS, STARTER_ACCOUNTS, STARTER_JOURNALS } from "./chart";

export default defineModule({
  name: "accounting",
  version: "0.21.0",
  label: "Accounting",
  category: "Finance",
  application: true,
  depends: ["contacts"],
  entities: {
    "accounting.account": { table: "account", shared: true },
    "accounting.journal": { table: "journal", shared: true },
    "accounting.dimension": { table: "analytic_dimension", shared: true },
    "accounting.value": { table: "analytic_value", shared: true },
    "accounting.move": { table: "move", outletColumn: "outlet_id" },
    "accounting.line": { table: "move_line", outletColumn: "outlet_id" },
    "accounting.bank": { table: "bank_statement_line", shared: true },
    "accounting.currency": { table: "currency", shared: true },
    "accounting.recurring": { table: "recurring_entry", shared: true },
    "accounting.budget": { table: "budget_line", shared: true },
    "accounting.deferral": { table: "deferral", shared: true },
    "accounting.loan": { table: "loan", outletColumn: "outlet_id" },
  },
  ownedTables: ["move_review", "accounting_company", "account_tag_link", "account_tag", "loan_payment", "loan_line", "loan", "analytic_model", "deferral_run", "deferral", "bank_rule", "bank_match_extra", "currency_rate", "currency", "company_currency", "fiscal_close", "recurring_entry", "budget_line", "bank_statement_line", "account_setting", "accounting_lock", "analytic_value", "analytic_dimension", "journal", "account"],
  // The ledger is history: once there are entries, uninstalling is refused (disable instead).
  appendOnlyTables: ["tax_return", "move_hash", "move_line_tag", "move_line", "move"],
  groups: [
    { key: "accounting.reader", label: "Accounting: Read only", implies: ["contacts.reader", "base.user"], scopable: true },
    { key: "accounting.user", label: "Accounting: Accountant (enter and post entries)", implies: ["accounting.reader"], scopable: true },
    // Company-wide: sets up the chart, locks periods, reverses entries.
    { key: "accounting.manager", label: "Accounting: Manager (chart, reversals, period lock)", implies: ["accounting.user"] },
  ],
  acl: [
    { group: "accounting.reader", entity: "accounting.account", read: true },
    { group: "accounting.reader", entity: "accounting.journal", read: true },
    { group: "accounting.reader", entity: "accounting.dimension", read: true },
    { group: "accounting.reader", entity: "accounting.value", read: true },
    { group: "accounting.reader", entity: "accounting.move", read: true },
    { group: "accounting.reader", entity: "accounting.line", read: true },
    { group: "accounting.reader", entity: "accounting.bank", read: true },
    { group: "accounting.reader", entity: "accounting.recurring", read: true },
    { group: "accounting.reader", entity: "accounting.currency", read: true },
    { group: "accounting.manager", entity: "accounting.currency", read: true, write: true, create: true, delete: true },
    { group: "accounting.reader", entity: "accounting.budget", read: true },
    { group: "accounting.reader", entity: "accounting.deferral", read: true },
    { group: "accounting.manager", entity: "accounting.deferral", read: true, write: true, create: true, delete: true },
    { group: "accounting.reader", entity: "accounting.loan", read: true },
    // pay = book an instalment.
    { group: "accounting.manager", entity: "accounting.loan", read: true, write: true, create: true, delete: true, actions: ["pay"] },
    { group: "accounting.manager", entity: "accounting.recurring", read: true, write: true, create: true, delete: true },
    { group: "accounting.manager", entity: "accounting.budget", read: true, write: true, create: true, delete: true },
    // Importing a statement and matching its lines to the books.
    { group: "accounting.user", entity: "accounting.bank", read: true, write: true, create: true, delete: true },
    // post = turn a draft into a permanent entry.
    { group: "accounting.user", entity: "accounting.move", read: true, write: true, create: true, delete: true, actions: ["post"] },
    // configure = chart of accounts, journals, tags, settings; reverse = undo a posted entry; lock = close a period.
    { group: "accounting.manager", entity: "accounting.account", read: true, actions: ["configure"] },
    { group: "accounting.manager", entity: "accounting.move", read: true, write: true, create: true, delete: true, actions: ["post", "reverse", "lock"] },
  ],
  menus: [{ key: "accounting.root", label: "Accounting", route: "/accounting", groups: ["accounting.reader"], sequence: 60 }],
  roles: [
    { name: "Accounting Reader", groups: ["accounting.reader"] },
    { name: "Accountant", groups: ["accounting.user"] },
    { name: "Chief Accountant", groups: ["accounting.manager"] },
  ],
  async install({ tx, tenantId }) {
    for (const a of STARTER_ACCOUNTS) {
      await tx.query("INSERT INTO account (tenant_id, code, name, type, subtype) VALUES ($1,$2,$3,$4,$5)", [tenantId, a.code, a.name, a.type, a.subtype ?? null]);
    }
    for (const j of STARTER_JOURNALS) {
      await tx.query("INSERT INTO journal (tenant_id, code, name, kind) VALUES ($1,$2,$3,$4)", [tenantId, j.code, j.name, j.kind]);
    }
    for (const [key, code] of Object.entries(DEFAULT_SETTINGS)) {
      await tx.query("INSERT INTO account_setting (tenant_id, key, account_id) SELECT $1, $2, id FROM account WHERE code = $3", [tenantId, key, code]);
    }
    await tx.query("INSERT INTO analytic_dimension (tenant_id, key, name) VALUES ($1, 'business_line', 'Business line')", [tenantId]);
    await tx.query("INSERT INTO company_currency (tenant_id, base_code) VALUES ($1, 'BDT') ON CONFLICT DO NOTHING", [tenantId]);
    await tx.query("INSERT INTO currency (tenant_id, code, name, symbol) VALUES ($1, 'BDT', 'Bangladeshi taka', '৳') ON CONFLICT DO NOTHING", [tenantId]);
  },
  /** Companies installed before a default existed get it now, without touching anything they changed. */
  async upgrade({ tx, tenantId }) {
    await tx.query("INSERT INTO company_currency (tenant_id, base_code) VALUES ($1, 'BDT') ON CONFLICT DO NOTHING", [tenantId]);
    await tx.query("INSERT INTO currency (tenant_id, code, name, symbol) VALUES ($1, 'BDT', 'Bangladeshi taka', '৳') ON CONFLICT DO NOTHING", [tenantId]);
    for (const a of STARTER_ACCOUNTS) {
      await tx.query("INSERT INTO account (tenant_id, code, name, type, subtype) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, code) DO NOTHING", [tenantId, a.code, a.name, a.type, a.subtype ?? null]);
    }
    for (const [key, code] of Object.entries(DEFAULT_SETTINGS)) {
      await tx.query(
        "INSERT INTO account_setting (tenant_id, key, account_id) SELECT $1, $2, id FROM account WHERE code = $3 ON CONFLICT (tenant_id, key) DO NOTHING",
        [tenantId, key, code],
      );
    }
  },
});
