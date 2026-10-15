/** How each app looks in the launcher and which sections its top menu shows. Keyed by the route in the module's menu entry. */
export interface AppNav {
  icon: string;
  color: string;
  sections: { label: string; href: string }[];
}

export const APP_NAV: Record<string, AppNav> = {
  "/contacts": { icon: "users", color: "#5b4bdb", sections: [{ label: "Contacts", href: "/contacts" }] },
  "/catalog/products": { icon: "box", color: "#0f8f6f", sections: [{ label: "Products", href: "/catalog/products" }, { label: "Units", href: "/catalog/units" }] },
  "/inventory": {
    icon: "warehouse",
    color: "#c9731a",
    sections: [
      { label: "Stock", href: "/inventory" }, { label: "Receive", href: "/inventory/receive" }, { label: "Issue / move / count", href: "/inventory/move" },
      { label: "History", href: "/inventory/history" }, { label: "Expiry", href: "/inventory/expiry" }, { label: "Value", href: "/inventory/valuation" }, { label: "Locations", href: "/inventory/locations" },
    ],
  },
  "/purchase": { icon: "cart", color: "#1f5bb8", sections: [{ label: "Purchase orders", href: "/purchase" }] },
  "/sales": { icon: "tag", color: "#d6455d", sections: [{ label: "Sales orders", href: "/sales" }] },
  "/billing": {
    icon: "receipt",
    color: "#7a4fd0",
    sections: [
      { label: "Customer invoices", href: "/billing?type=customer" }, { label: "Supplier bills", href: "/billing?type=supplier" }, { label: "Payments", href: "/billing/payments" },
      { label: "Who owes whom", href: "/billing/reports/aged" }, { label: "VAT", href: "/billing/reports/vat" },
    ],
  },
  "/accounting": {
    icon: "book",
    color: "#0e7a8a",
    sections: [
      { label: "Overview", href: "/accounting" }, { label: "Journal entries", href: "/accounting/entries" }, { label: "Accounts", href: "/accounting/accounts" },
      { label: "Trial balance", href: "/accounting/reports/trial-balance" }, { label: "Profit and loss", href: "/accounting/reports/profit-loss" },
      { label: "Balance sheet", href: "/accounting/reports/balance-sheet" }, { label: "Ledger", href: "/accounting/reports/ledger" }, { label: "Settings", href: "/accounting/settings" },
    ],
  },
  "/imports": { icon: "ship", color: "#2b6cb0", sections: [{ label: "Letters of credit", href: "/imports" }, { label: "Landed costs", href: "/imports/costs" }] },
  "/coldstorage": { icon: "snow", color: "#3a8fd8", sections: [{ label: "Contracts", href: "/coldstorage" }, { label: "Income per client", href: "/coldstorage/income" }] },
  "/fleet": { icon: "truck", color: "#b45309", sections: [{ label: "Vans and profit", href: "/fleet" }, { label: "Trips", href: "/fleet/trips" }, { label: "Crew pay", href: "/fleet/crew" }] },
  "/assets": { icon: "wrench", color: "#6b6b2a", sections: [{ label: "Fixed assets", href: "/assets" }] },
  "/coldchain": { icon: "chart", color: "#1b1740", sections: [{ label: "Reports", href: "/coldchain" }] },
  "/notes": { icon: "note", color: "#e0a100", sections: [{ label: "Notes", href: "/notes" }] },
  "/notes/digest": { icon: "note", color: "#e0a100", sections: [{ label: "Digest", href: "/notes/digest" }] },
  "/apps": { icon: "grid", color: "#5e5a75", sections: [{ label: "Apps", href: "/apps" }] },
  "/settings": {
    icon: "gear",
    color: "#5e5a75",
    sections: [{ label: "General", href: "/settings" }, { label: "Users", href: "/settings/users" }, { label: "Roles", href: "/settings/roles" }, { label: "Outlets", href: "/settings/outlets" }, { label: "Audit", href: "/settings/audit" }],
  },
};

export const FALLBACK: AppNav = { icon: "grid", color: "#5e5a75", sections: [] };

/** The app a pathname belongs to: the longest route that is a prefix of it. */
export function appForPath(path: string): string | null {
  let best: string | null = null;
  for (const r of Object.keys(APP_NAV)) {
    if ((path === r || path.startsWith(r + "/")) && (!best || r.length > best.length)) best = r;
  }
  return best;
}
