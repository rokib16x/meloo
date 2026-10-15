import { createParty } from "../../../modules/contacts/service";
import { createPrescription, setSchedule } from "../../../modules/pharmacy/service";
import { createRegister } from "../../../modules/pos/service";
import type { Ctx } from "@/platform/security/authorize";
import { day, product, rootOutlet, stock, units } from "./helpers";

/** A pharmacy: medicines in batches with expiry (one batch close to it), prescription and controlled items, a patient with a prescription. */
export async function pharmacyDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const u = await units(ctx);
  const med = async (sku: string, name: string, price: string, cost: string) => (await product(ctx, { sku, name, salePrice: price, cost, tracking: "lot_expiry" }, u)).id;
  const para = await med("PH-PCM", "Paracetamol 500mg (strip of 10)", "20", "12");
  const antacid = await med("PH-ANT", "Antacid tablets (strip)", "35", "22");
  const amox = await med("PH-AMX", "Amoxicillin 500mg (strip of 10)", "120", "80");
  const azi = await med("PH-AZI", "Azithromycin 500mg (strip of 3)", "180", "120");
  const morph = await med("PH-MOR", "Morphine 10mg (ampoule)", "300", "200");
  await stock(ctx, [
    { productId: para, qty: "400", cost: "12", lot: "PCM-2601", expiryInDays: 500 }, { productId: antacid, qty: "200", cost: "22", lot: "ANT-2603", expiryInDays: 380 },
    { productId: amox, qty: "40", cost: "80", lot: "AMX-2512", expiryInDays: 25 }, { productId: amox, qty: "120", cost: "80", lot: "AMX-2606", expiryInDays: 420 },
    { productId: azi, qty: "80", cost: "120", lot: "AZI-2604", expiryInDays: 330 }, { productId: morph, qty: "30", cost: "200", lot: "MOR-2602", expiryInDays: 260 },
  ]);
  await setSchedule(ctx, { productId: amox, schedule: "rx", genericName: "Amoxicillin", strength: "500 mg", form: "capsule" });
  await setSchedule(ctx, { productId: azi, schedule: "rx", genericName: "Azithromycin", strength: "500 mg", form: "tablet" });
  await setSchedule(ctx, { productId: morph, schedule: "controlled", genericName: "Morphine", strength: "10 mg", form: "injection" });
  await setSchedule(ctx, { productId: para, schedule: "otc", genericName: "Paracetamol", strength: "500 mg", form: "tablet" });
  const patient = await createParty(ctx, { name: "Rafiq Ahmed", isCustomer: true, phone: "+8801711000123", city: "Dhaka" });
  await createPrescription(ctx, { outletId: root, patientId: patient.id, prescriberName: "Dr. Sultana Haque", prescriberReg: "BMDC-A-45821", issuedOn: day(-2), validDays: 30, lines: [{ productId: amox, qty: "2", directions: "1 capsule 3 times a day for 7 days" }] });
  await createRegister(ctx, { outletId: root, name: "Dispensary", defaultTaxRate: "0" });
  await createParty(ctx, { name: "MediSource Distributors", isSupplier: true, phone: "+8801700000020" });
}
