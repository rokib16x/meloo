import { defineModule } from "@/platform/modules/define";

/** Glue: the till enforces prescriptions, and every handover is logged against the prescription. */
export default defineModule({
  name: "pharmacy_pos",
  version: "0.1.0",
  label: "Pharmacy + Point of sale",
  category: "Sales",
  depends: ["pharmacy", "pos", "pos_stock"],
  autoInstallWith: ["pharmacy", "pos"],
  groups: [
    { key: "pharmacy_pos.counter", label: "Pharmacist at the counter (sells and dispenses)", implies: ["pharmacy.pharmacist", "pos_stock.cashier"], scopable: true },
  ],
  roles: [{ name: "Pharmacist (counter)", groups: ["pharmacy_pos.counter"] }],
});
