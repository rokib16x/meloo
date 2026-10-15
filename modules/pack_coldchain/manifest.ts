import { defineModule } from "@/platform/modules/define";

/** The three business lines every document and ledger line can be tagged with. Codes are what the other apps look up (fleet uses TRN). */
export const BUSINESS_LINES = [
  { code: "TRD", name: "Trading" },
  { code: "CLD", name: "Cold storage" },
  { code: "TRN", name: "Transport" },
] as const;

/** Industry pack: frozen-food import and trading, cold storage for clients, and freezer-van transport in one company. */
export default defineModule({
  name: "pack_coldchain",
  version: "0.1.0",
  label: "Cold chain pack",
  category: "Industry packs",
  application: true,
  depends: ["accounting", "billing", "sales_billing", "purchase_billing", "stock_account", "landed_cost", "coldstorage", "fleet", "assets"],
  groups: [{ key: "pack_coldchain.reader", label: "Cold chain: Reports", implies: ["accounting.reader"] }],
  menus: [{ key: "pack_coldchain.root", label: "Cold chain reports", route: "/coldchain", groups: ["pack_coldchain.reader"], sequence: 90 }],
  roles: [
    {
      name: "Cold Chain Manager",
      groups: ["pack_coldchain.reader", "purchase.manager", "sales.manager", "inventory.manager", "landed_cost.manager", "coldstorage.manager", "fleet.manager", "assets.manager", "billing.manager", "contacts.manager", "catalog.manager"],
    },
  ],
  async install({ tx, tenantId }) {
    const dim = (await tx.query("SELECT id FROM analytic_dimension WHERE key = 'business_line'")).rows[0].id as string;
    for (const b of BUSINESS_LINES) {
      await tx.query("INSERT INTO analytic_value (tenant_id, dimension_id, code, name) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, dimension_id, code) DO NOTHING", [tenantId, dim, b.code, b.name]);
    }
  },
});
