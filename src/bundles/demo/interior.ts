import { createParty } from "../../../modules/contacts/service";
import { acceptQuote, addCost, createProject, saveQuote, sendQuote, setPhaseProgress } from "../../../modules/interior/service";
import type { Ctx } from "@/platform/security/authorize";
import { day, rootOutlet } from "./helpers";

/** An interior company: one apartment fit-out under way (accepted quotation, phase progress, site costs) and one quotation waiting for an answer. */
export async function interiorDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const home = await createParty(ctx, { name: "Nadia Karim", isCustomer: true, phone: "+8801711000077", city: "Dhaka" });
  const cafe = await createParty(ctx, { name: "Brew & Co (cafe)", isCustomer: true, phone: "+8801711000078", city: "Dhaka" });
  await createParty(ctx, { name: "Timber & Board Suppliers", isSupplier: true, phone: "+8801700000030" });
  await createParty(ctx, { name: "Sparks Electrical Works", isSupplier: true, phone: "+8801700000031" });
  const p = await createProject(ctx, { outletId: root, name: "Banani duplex fit-out", clientId: home.id, siteAddress: "House 14, Road 7, Banani", startOn: day(-20) });
  const q = await saveQuote(ctx, {
    projectId: p.id, discountPct: "5", taxRate: "15", validUntil: day(30),
    phases: [
      { name: "Design and approvals", days: 14, lines: [{ description: "Concept and 3D drawings", unit: "lot", qty: "1", unitPrice: "60000", unitCost: "25000" }] },
      { name: "Civil and electrical", days: 30, lines: [{ description: "Partition and false ceiling", unit: "sqm", qty: "120", unitPrice: "1800", unitCost: "1100" }, { description: "Electrical rewiring", unit: "lot", qty: "1", unitPrice: "90000", unitCost: "55000" }] },
      { name: "Carpentry and finishing", days: 45, lines: [{ description: "Wardrobes and kitchen cabinets", unit: "lot", qty: "1", unitPrice: "350000", unitCost: "230000" }, { description: "Painting", unit: "sqm", qty: "300", unitPrice: "250", unitCost: "140" }] },
    ],
  });
  await sendQuote(ctx, q.id);
  const done = await acceptQuote(ctx, { quoteId: q.id, startOn: day(-20), installments: [{ label: "Advance", pct: "30", trigger: "acceptance" }, { label: "After civil works", pct: "40", trigger: "phase_done", phaseSeq: 2 }, { label: "At handover", pct: "30", trigger: "handover" }] });
  await setPhaseProgress(ctx, done.phases[0]!.id, 100);
  await setPhaseProgress(ctx, done.phases[1]!.id, 45);
  await addCost(ctx, { projectId: p.id, phaseId: done.phases[0]!.id, costDate: day(-12), kind: "other", description: "Survey and drawing prints", amount: "9500", paidVia: "cash" });
  await addCost(ctx, { projectId: p.id, phaseId: done.phases[1]!.id, costDate: day(-5), kind: "material", description: "Gypsum boards and channels", amount: "84000", paidVia: "bank" });
  await addCost(ctx, { projectId: p.id, phaseId: done.phases[1]!.id, costDate: day(-2), kind: "labour", description: "Carpenters and electricians, week 2", amount: "46000", paidVia: "cash" });
  const lead = await createProject(ctx, { outletId: root, name: "Dhanmondi cafe fit-out", clientId: cafe.id });
  await sendQuote(ctx, (await saveQuote(ctx, { projectId: lead.id, taxRate: "15", phases: [{ name: "Fit-out", days: 40, lines: [{ description: "Counter and seating", qty: "1", unitPrice: "420000", unitCost: "290000" }] }] })).id);
}
