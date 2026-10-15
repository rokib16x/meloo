import { defineModule } from "@/platform/modules/define";

/** Glue: till sales, refunds and cash differences are booked to the ledger as they happen. */
export default defineModule({
  name: "pos_accounting",
  version: "0.1.0",
  label: "Point of sale + Accounting",
  category: "Finance",
  depends: ["pos", "accounting"],
  autoInstallWith: ["pos", "accounting"],
  async install({ tx, tenantId }) {
    await tx.query("INSERT INTO journal (tenant_id, code, name, kind) VALUES ($1, 'POS', 'Point of sale', 'sales') ON CONFLICT (tenant_id, code) DO NOTHING", [tenantId]);
  },
});
