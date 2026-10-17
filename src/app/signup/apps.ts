/** The apps a new company can pick, grouped the way a person thinks about their day. tests/signup.test.ts checks every app is listed once. */
export const SIGNUP_GROUPS: { title: string; apps: string[] }[] = [
  { title: "Selling", apps: ["crm", "sales", "shop", "pos", "restaurant", "retail", "pharmacy", "chain", "subscriptions"] },
  { title: "Website and marketing", apps: ["website", "marketing", "events", "surveys"] },
  { title: "Stock and buying", apps: ["catalog", "inventory", "purchase", "landed_cost", "manufacturing", "quality", "maintenance", "coldstorage", "fleet"] },
  { title: "Money", apps: ["accounting", "billing", "assets", "approvals", "expenses"] },
  { title: "People", apps: ["hr", "payroll", "recruitment", "planning"] },
  { title: "Services", apps: ["projects", "helpdesk", "interior", "appointments"] },
  { title: "Productivity", apps: ["contacts", "calendar", "notes", "documents", "knowledge", "sign", "dashboards", "todo", "discuss", "mail_gateway"] },
];

/** Modules that are offered through a business type, not on their own. */
export const NOT_LISTED = new Set(["pack_coldchain"]);

const ICON: Record<string, string> = { hr: "people", landed_cost: "imports", pack_coldchain: "coldchain", mail_gateway: "mail" };
export const iconFor = (module: string): string => ICON[module] ?? module;

export const COUNTRIES = ["Bangladesh", "India", "Pakistan", "Nepal", "Sri Lanka", "United Arab Emirates", "Saudi Arabia", "Malaysia", "Singapore", "United Kingdom", "United States", "Canada", "Australia", "Other"];
