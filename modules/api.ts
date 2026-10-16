import type { ApiResource } from "@/platform/api/resource";
import { contacts } from "./contacts/api";
import { products, productCategories, units } from "./catalog/api";
import { quotations } from "./sales/api";
import { calendarEvents } from "./calendar/api";
import { boms, manufacturingOrders, workCenters, workOrders } from "./manufacturing/api";
import { planningSlots, shiftRoles } from "./planning/api";
import { payComponents, payContracts, payRuns, paySlips } from "./payroll/api";
import { qualityPoints, qualityChecks } from "./quality/api";
import { articles } from "./knowledge/api";
import { documents, documentFolders } from "./documents/api";
import { openings, applicants, applicantStages } from "./recruitment/api";
import { subscriptions, subscriptionPlans } from "./subscriptions/api";
import { tickets, helpdeskTeams, ticketStages, slaPolicies } from "./helpdesk/api";
import { expenseCategories, expenses } from "./expenses/api";
import { attendances, employees, departments, jobs, leaveTypes, holidays, leaveAllocations, leaveRequests } from "./hr/api";
import { projects, tasks, taskStages, timesheets } from "./projects/api";
import { leads, crmStages, lostReasons, crmTags, salesTeams } from "./crm/api";

/** Every resource the public API serves. Add a module's declarations here; the router, discovery, OpenAPI document and contract tests pick them up. */
export const RESOURCES: ApiResource[] = [contacts, products, productCategories, units, quotations, leads, crmStages, lostReasons, crmTags, salesTeams, projects, tasks, taskStages, timesheets, employees, departments, jobs, leaveTypes, holidays, leaveAllocations, leaveRequests, attendances, expenseCategories, expenses, tickets, helpdeskTeams, ticketStages, slaPolicies, boms, manufacturingOrders, workCenters, workOrders, subscriptions, subscriptionPlans, openings, applicants, applicantStages, documents, documentFolders, articles, qualityPoints, qualityChecks, payComponents, payContracts, payRuns, paySlips, planningSlots, shiftRoles, calendarEvents];
