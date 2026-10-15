import { defineModule } from "@/platform/modules/define";

/** Medicine schedules (over the counter, prescription, controlled), prescriptions with what is still to be dispensed, and the dispensing log. */
export default defineModule({
  name: "pharmacy",
  version: "0.1.0",
  label: "Pharmacy",
  category: "Sales",
  application: true,
  depends: ["catalog", "contacts", "inventory"],
  entities: {
    "pharmacy.item": { table: "pharmacy_item", shared: true },
    "pharmacy.prescription": { table: "pharmacy_prescription", outletColumn: "outlet_id" },
    "pharmacy.dispense": { table: "pharmacy_dispense", outletColumn: "outlet_id" },
  },
  ownedTables: ["pharmacy_item"],
  appendOnlyTables: ["pharmacy_dispense", "pharmacy_rx_line", "pharmacy_prescription"],
  groups: [
    { key: "pharmacy.technician", label: "Pharmacy: Technician (enter prescriptions, see the log)", implies: ["catalog.user", "contacts.reader", "base.user"], scopable: true },
    { key: "pharmacy.pharmacist", label: "Pharmacy: Pharmacist (dispense, void prescriptions, set schedules)", implies: ["pharmacy.technician"], scopable: true },
  ],
  acl: [
    { group: "pharmacy.technician", entity: "pharmacy.item", read: true },
    { group: "pharmacy.technician", entity: "pharmacy.prescription", read: true, create: true },
    { group: "pharmacy.technician", entity: "pharmacy.dispense", read: true },
    // dispense = hand over prescription and controlled medicine; void = cancel a prescription.
    { group: "pharmacy.pharmacist", entity: "pharmacy.item", read: true, write: true, create: true },
    { group: "pharmacy.pharmacist", entity: "pharmacy.prescription", read: true, write: true, create: true, actions: ["dispense", "void"] },
    { group: "pharmacy.pharmacist", entity: "pharmacy.dispense", read: true },
  ],
  menus: [{ key: "pharmacy.root", label: "Pharmacy", route: "/pharmacy", groups: ["pharmacy.technician"], sequence: 22 }],
  roles: [
    { name: "Pharmacy Technician", groups: ["pharmacy.technician"] },
    { name: "Pharmacist", groups: ["pharmacy.pharmacist"] },
  ],
});
