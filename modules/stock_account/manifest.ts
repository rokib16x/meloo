import { defineModule } from "@/platform/modules/define";

/**
 * Glue: every stock movement is valued into the ledger as it happens (perpetual inventory).
 * Goods in -> stock / goods received not billed. Goods sold -> cost of goods sold / stock. Counts -> stock / adjustments.
 * Installs itself when Accounting and Inventory are both present.
 */
export default defineModule({
  name: "stock_account",
  version: "0.1.0",
  label: "Inventory + Accounting",
  category: "Finance",
  depends: ["accounting", "inventory"],
  autoInstallWith: ["accounting", "inventory"],
  async install({ tx, tenantId }) {
    await tx.query("INSERT INTO journal (tenant_id, code, name, kind) VALUES ($1, 'STK', 'Stock valuation', 'general') ON CONFLICT DO NOTHING", [tenantId]);
  },
});
