import { createParty } from "../../../modules/contacts/service";
import { createLead, listStages as crmStages, moveStage as crmMove } from "../../../modules/crm/service";
import { createProject, createTask, listStages, logTime, moveTask } from "../../../modules/projects/service";
import type { Ctx } from "@/platform/security/authorize";
import { day } from "./helpers";

/** A services company: two clients, a billable project with tasks and logged hours, and a small sales pipeline. */
export async function servicesDemo(ctx: Ctx): Promise<void> {
  const acme = await createParty(ctx, { name: "Acme Retail", isCustomer: true, email: "accounts@acme.example", city: "Dhaka" });
  await createParty(ctx, { name: "Blue Bay Hotels", isCustomer: true, email: "office@bluebay.example", city: "Cox's Bazar" });
  const stages = await listStages(ctx);
  const project = await createProject(ctx, { name: "Online store build", customerId: acme.id, billable: true, hourlyRate: "2500", allocatedHours: "120", startDate: day(-14) });
  const design = await createTask(ctx, { projectId: project.id, title: "Design the storefront", plannedHours: "30", priority: 2, deadline: day(5) });
  const build = await createTask(ctx, { projectId: project.id, title: "Build checkout and payments", plannedHours: "50", priority: 3, deadline: day(20) });
  await createTask(ctx, { projectId: project.id, title: "Load the product catalogue", plannedHours: "20" });
  await moveTask(ctx, design.id, stages[3]!.id);
  await moveTask(ctx, build.id, stages[1]!.id);
  for (const [n, h] of [[-6, "6"], [-5, "7.5"], [-4, "5"], [-1, "3.5"]] as const) await logTime(ctx, { projectId: project.id, taskId: n < -3 ? design.id : build.id, workDate: day(n), hours: h, description: "Working session" });
  const crm = await crmStages(ctx);
  await createLead(ctx, { name: "Blue Bay booking portal", companyName: "Blue Bay Hotels", expectedRevenue: "850000", source: "referral", expectedClose: day(30) });
  const deal = await createLead(ctx, { name: "Acme loyalty app", kind: "opportunity", contactName: "Acme Retail", expectedRevenue: "1200000", priority: 2, expectedClose: day(45) });
  await crmMove(ctx, deal.id, crm[1]!.id);
}
