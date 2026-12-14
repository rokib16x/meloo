/** How each app looks in the launcher and which sections its top menu shows. Keyed by the route in the module's menu entry. */
export interface NavLink { label: string; href: string }
/** A top-bar menu: a plain link, or a dropdown whose items may sit under small headings (the ERP's "Operations > Transfers > Receipts"). */
export interface NavMenu { label: string; href?: string; groups?: { heading?: string; items: NavLink[] }[] }

export interface AppNav {
  icon: string;
  color: string;
  /** Every leaf link of the app, flat. Used for the active marker and the command palette. */
  sections: NavLink[];
  /** When present the top bar shows these menus instead of the flat sections. */
  menus?: NavMenu[];
}

/** An app whose top bar has dropdown menus; `sections` is derived from them. */
function withMenus(icon: string, color: string, menus: NavMenu[]): AppNav {
  const sections = menus.flatMap((m) => (m.href ? [{ label: m.label, href: m.href }] : (m.groups ?? []).flatMap((g) => g.items)));
  return { icon, color, menus, sections };
}

export const APP_NAV: Record<string, AppNav> = {
  "/shop": withMenus("shop", "#be123c", [{ label: "Shop", href: "/shop" }]),
  "/mail": withMenus("mail", "#0f766e", [{ label: "Addresses", href: "/mail" }]),
  "/discuss": withMenus("discuss", "#714b67", [{ label: "Chat", href: "/discuss" }]),
  "/todo": withMenus("todo", "#16a34a", [{ label: "My list", href: "/todo" }]),
  "/appointments": withMenus("appointments", "#0e7490", [
    { label: "Appointments", href: "/appointments" },
    { label: "Schedule", groups: [{ items: [{ label: "Week board", href: "/appointments/schedule" }, { label: "Upcoming bookings", href: "/appointments/bookings" }, { label: "To confirm", href: "/appointments/bookings?f=pending" }, { label: "My bookings", href: "/appointments/bookings?f=mine,upcoming" }, { label: "Book for a customer", href: "/appointments/book" }, { label: "Shared links", href: "/appointments/links" }] }] },
    { label: "Reporting", groups: [{ items: [{ label: "Bookings analysis", href: "/appointments/reports" }, { label: "All bookings", href: "/appointments/bookings?f=" }, { label: "Ratings", href: "/appointments/ratings" }, { label: "Answers", href: "/appointments/answers" }] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Resources", href: "/appointments/resources" }, { label: "Closing days", href: "/appointments/closing" }, { label: "Google Calendar", href: "/appointments/types" }] }] },
  ]),
  "/dashboards": withMenus("dashboards", "#6d28d9", [{ label: "My boards", href: "/dashboards" }]),
  "/calendar": withMenus("calendar", "#a21caf", [
    { label: "Calendar", groups: [{ items: [{ label: "Month", href: "/calendar" }, { label: "Agenda", href: "/calendar?view=list" }, { label: "My meetings", href: "/calendar?mine=1" }] }] },
    { label: "New meeting", href: "/calendar/new" },
  ]),
  "/surveys": withMenus("surveys", "#0891b2", [
    { label: "Surveys", href: "/surveys" },
  ]),
  "/marketing": withMenus("marketing", "#db2777", [
    { label: "Campaigns", href: "/marketing" },
    { label: "Mailing lists", href: "/marketing/lists" },
  ]),
  "/events": withMenus("events", "#ea580c", [
    { label: "Events", href: "/events" },
  ]),
  "/maintenance": withMenus("maintenance", "#475569", [
    { label: "Requests", groups: [{ items: [{ label: "Open requests", href: "/maintenance" }, { label: "All requests", href: "/maintenance?all=1" }, { label: "My requests", href: "/maintenance?mine=1" }] }] },
    { label: "Equipment", href: "/maintenance/equipment" },
  ]),
  "/sign": withMenus("sign", "#4f46e5", [
    { label: "Requests", href: "/sign" },
    { label: "New request", href: "/sign/new" },
  ]),
  "/website": withMenus("website", "#0d9488", [
    { label: "Pages", href: "/website" },
    { label: "Blog posts", href: "/website/posts" },
    { label: "Messages", href: "/website/messages" },
  ]),
  "/contacts": { icon: "contacts", color: "#5b4bdb", sections: [{ label: "Contacts", href: "/contacts" }] },
  "/crm": withMenus("crm", "#8a3ffc", [
    { label: "Sales", groups: [{ items: [{ label: "Pipeline", href: "/crm" }, { label: "New lead", href: "/crm/new" }, { label: "Duplicates", href: "/crm/duplicates" }, { label: "Customers", href: "/contacts" }] }] },
    { label: "Reporting", groups: [{ items: [
      { label: "Forecast", href: "/crm/reports/forecast" }, { label: "Pipeline report", href: "/crm/reports/pipeline" }, { label: "Leads", href: "/crm/reports/leads" }, { label: "Salespersons", href: "/crm/reports/salespersons" }, { label: "Won and lost", href: "/crm/reports/outcome" },
    ] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Stages, tags and lost reasons", href: "/crm/setup" }] }] },
  ]),
  "/projects": withMenus("projects", "#0d9488", [
    { label: "Projects", href: "/projects" },
    { label: "Tasks", groups: [{ items: [{ label: "All tasks", href: "/projects/tasks" }, { label: "Timesheets", href: "/projects/time" }] }] },
    { label: "Reporting", groups: [
      { heading: "Tasks analysis", items: [{ label: "By project", href: "/projects/reports/tasks-project" }, { label: "By stage", href: "/projects/reports/tasks-stage" }, { label: "By assignee", href: "/projects/reports/tasks-assignee" }, { label: "By status", href: "/projects/reports/tasks-state" }] },
      { heading: "Timesheet reports", items: [{ label: "By employee", href: "/projects/reports/time-employee" }, { label: "By project", href: "/projects/reports/time-project" }, { label: "By task", href: "/projects/reports/time-task" }, { label: "By billing type", href: "/projects/reports/time-billing" }] },
    ] },
    { label: "Configuration", groups: [{ items: [{ label: "Setup", href: "/projects/setup" }] }] },
  ]),
  "/hr": withMenus("people", "#c2410c", [
    { label: "Employees", groups: [{ items: [{ label: "Directory", href: "/hr" }, { label: "Organisation chart", href: "/hr/org" }, { label: "Skills", href: "/hr/skills" }, { label: "Certifications", href: "/hr/certifications" }] }] },
    { label: "Departments", href: "/hr/departments" },
    { label: "Time off", groups: [
      { heading: "My time", items: [{ label: "My time off", href: "/hr/leave" }, { label: "My requests", href: "/hr/leave/requests?f=mine" }] },
      { heading: "Management", items: [{ label: "Requests", href: "/hr/leave/requests" }, { label: "Allocations", href: "/hr/leave/allocations" }, { label: "Overview", href: "/hr/leave/overview" }] },
    ] },
    { label: "Attendance", href: "/hr/attendance" },
    { label: "Reporting", groups: [
      { heading: "Headcount", items: [{ label: "By department", href: "/hr/reports/headcount-department" }, { label: "By job position", href: "/hr/reports/headcount-job" }, { label: "By manager", href: "/hr/reports/headcount-manager" }, { label: "By hiring year", href: "/hr/reports/headcount-year" }] },
      { heading: "Time off reports", items: [{ label: "By employee", href: "/hr/reports/leave-employee" }, { label: "By type", href: "/hr/reports/leave-type" }, { label: "By month", href: "/hr/reports/leave-month" }] },
      { heading: "Attendance reports", items: [{ label: "Hours worked", href: "/hr/reports/attendance" }] },
    ] },
    { label: "Configuration", groups: [
      { heading: "Employee", items: [{ label: "Job positions", href: "/hr/config/jobs" }, { label: "Employee types", href: "/hr/config/types" }, { label: "Work locations", href: "/hr/config/locations" }, { label: "Departure reasons", href: "/hr/config/reasons" }, { label: "Skills", href: "/hr/skills" }, { label: "Onboarding and offboarding", href: "/hr/config/plans" }] },
      { heading: "Time management", items: [{ label: "Kinds of leave", href: "/hr/setup#leave-types" }, { label: "Public holidays and weekend", href: "/hr/setup#holidays" }, { label: "Mandatory days", href: "/hr/config/mandatory" }, { label: "Leave that builds up", href: "/hr/setup#accruals" }] },
    ] },
  ]),
  "/expenses": withMenus("expenses", "#b7791f", [
    { label: "My expenses", groups: [{ items: [{ label: "My expenses", href: "/expenses" }, { label: "Expenses to process", href: "/expenses?f=state:submitted" }, { label: "New claim", href: "/expenses/new" }] }] },
    { label: "Reporting", groups: [{ items: [{ label: "Expenses analysis", href: "/expenses/analysis" }] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Kinds of expense", href: "/expenses/categories" }] }] },
  ]),
  "/planning": withMenus("planning", "#4338ca", [
    { label: "Schedule", groups: [{ items: [{ label: "By person", href: "/planning" }, { label: "By role", href: "/planning?g=role" }, { label: "Open shifts", href: "/planning?f=open" }] }] },
    { label: "Planning", groups: [{ items: [{ label: "My shifts", href: "/planning?f=mine&view=list" }, { label: "All shifts", href: "/planning?view=list" }] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Roles", href: "/planning/setup" }, { label: "Shift templates", href: "/planning/setup#templates" }] }] },
  ]),
  "/payroll": withMenus("payroll", "#9a3412", [
    { label: "Payslips", groups: [{ items: [{ label: "Payslips", href: "/payroll" }, { label: "Pay runs", href: "/payroll/runs" }] }] },
    { label: "Employees", groups: [{ items: [{ label: "Contracts", href: "/payroll/contracts" }, { label: "Payslip adjustments", href: "/payroll/adjustments" }] }] },
    { label: "Reporting", groups: [{ heading: "Payslip analysis", items: [{ label: "By month", href: "/payroll/reports/month" }, { label: "By employee", href: "/payroll/reports/employee" }, { label: "By department", href: "/payroll/reports/department" }, { label: "By pay component", href: "/payroll/reports/component" }] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Setup", href: "/payroll/setup" }] }] },
  ]),
  "/quality": { icon: "quality", color: "#15803d", sections: [{ label: "Checks", href: "/quality" }, { label: "Alerts", href: "/quality/alerts" }, { label: "What to check", href: "/quality/points" }] },
  "/knowledge": { icon: "knowledge", color: "#0f766e", sections: [{ label: "Articles", href: "/knowledge" }] },
  "/documents": { icon: "documents", color: "#475569", sections: [{ label: "Documents", href: "/documents" }, { label: "Trash", href: "/documents/trash" }, { label: "Setup", href: "/documents/setup" }] },
  "/recruitment": withMenus("recruitment", "#be185d", [
    { label: "Applications", groups: [{ items: [{ label: "By job positions", href: "/recruitment" }, { label: "All applications", href: "/recruitment/applications" }, { label: "My applications", href: "/recruitment/applications?f=mine,active" }] }] },
    { label: "Reporting", groups: [{ heading: "Applicant analysis", items: [{ label: "By opening", href: "/recruitment/reports/opening" }, { label: "By stage", href: "/recruitment/reports/stage" }, { label: "By month", href: "/recruitment/reports/month" }, { label: "By source", href: "/recruitment/reports/source" }, { label: "By refusal reason", href: "/recruitment/reports/refusal" }] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Job positions", href: "/recruitment/openings" }, { label: "Stages", href: "/recruitment/setup" }, { label: "Refuse reasons", href: "/recruitment/setup#reasons" }] }] },
  ]),
  "/subscriptions": { icon: "subscriptions", color: "#7c3aed", sections: [{ label: "Subscriptions", href: "/subscriptions" }, { label: "Churn", href: "/subscriptions/reports" }, { label: "Plans", href: "/subscriptions/plans" }] },
  "/helpdesk": withMenus("helpdesk", "#0369a1", [
    { label: "Overview", href: "/helpdesk" },
    { label: "Tickets", groups: [{ items: [{ label: "All tickets", href: "/helpdesk/tickets" }, { label: "New ticket", href: "/helpdesk/tickets/new" }] }] },
    { label: "Reporting", groups: [{ heading: "Tickets analysis", items: [
      { label: "By team", href: "/helpdesk/reports/team" }, { label: "By stage", href: "/helpdesk/reports/stage" }, { label: "By agent", href: "/helpdesk/reports/assignee" }, { label: "By channel", href: "/helpdesk/reports/channel" }, { label: "By priority", href: "/helpdesk/reports/priority" }, { label: "Customer ratings", href: "/helpdesk/ratings" },
    ] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Setup", href: "/helpdesk/setup" }] }] },
  ]),
  "/manufacturing": withMenus("manufacturing", "#4d7c0f", [
    { label: "Operations", groups: [{ items: [{ label: "Manufacturing orders", href: "/manufacturing" }, { label: "Work orders", href: "/manufacturing/work-orders" }, { label: "Shop floor", href: "/manufacturing/shop-floor" }, { label: "New order", href: "/manufacturing/orders/new" }] }] },
    { label: "Products", groups: [{ items: [{ label: "Bills of materials", href: "/manufacturing/boms" }, { label: "Products", href: "/catalog/products" }, { label: "Lots / serial numbers", href: "/inventory/lots" }] }] },
    { label: "Reporting", groups: [{ items: [{ label: "Work center report", href: "/manufacturing/reports/work-centers" }, { label: "Production by product", href: "/manufacturing/reports/production-product" }, { label: "Production by month", href: "/manufacturing/reports/production-month" }] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Work centers", href: "/manufacturing/work-centers" }] }] },
  ]),
  "/catalog/products": { icon: "catalog", color: "#0f8f6f", sections: [{ label: "Products", href: "/catalog/products" }, { label: "Templates", href: "/catalog/templates" }, { label: "Units", href: "/catalog/units" }] },
  "/inventory": withMenus("inventory", "#c9731a", [
    { label: "Overview", href: "/inventory" },
    { label: "Operations", groups: [
      { heading: "Transfers", items: [{ label: "Receipts", href: "/inventory/receipts" }, { label: "Deliveries", href: "/inventory/deliveries" }, { label: "Manufacturing", href: "/manufacturing" }] },
      { heading: "Adjustments", items: [{ label: "Receive", href: "/inventory/receive" }, { label: "Issue / move / count", href: "/inventory/move" }, { label: "Physical inventory", href: "/inventory/counts" }, { label: "Scan", href: "/inventory/scan" }] },
      { heading: "Procurement", items: [{ label: "Replenishment", href: "/inventory/reorder" }] },
    ] },
    { label: "Products", groups: [{ items: [{ label: "Products", href: "/catalog/products" }, { label: "Lots / serial numbers", href: "/inventory/lots" }, { label: "Expiry", href: "/inventory/expiry" }] }] },
    { label: "Reporting", groups: [{ items: [{ label: "Stock", href: "/inventory/stock" }, { label: "Moves history", href: "/inventory/history" }, { label: "Valuation", href: "/inventory/valuation" }] }, { heading: "Moves analysis", items: [{ label: "By product", href: "/inventory/analysis/product" }, { label: "By month", href: "/inventory/analysis/month" }, { label: "By other side", href: "/inventory/analysis/source" }, { label: "By location", href: "/inventory/analysis/location" }] }] },
    { label: "Configuration", groups: [
      { heading: "Warehouse management", items: [{ label: "Locations", href: "/inventory/locations" }, { label: "Putaway rules", href: "/inventory/putaway" }] },
      { heading: "Products", items: [{ label: "Templates", href: "/catalog/templates" }, { label: "Units", href: "/catalog/units" }] },
    ] },
  ]),
  "/pos": withMenus("pos", "#2f9e44", [
    { label: "Dashboard", href: "/pos" },
    { label: "Orders", groups: [{ items: [{ label: "Orders", href: "/pos/orders" }, { label: "Sessions", href: "/pos/sessions" }, { label: "Preparation display", href: "/pos/display" }, { label: "Customers", href: "/contacts" }] }] },
    { label: "Products", href: "/catalog/products" },
    { label: "Reporting", groups: [{ items: [{ label: "Sales only", href: "/pos/orders?kind=sale" }, { label: "Refunds", href: "/pos/orders?kind=refund" }, { label: "Sales details", href: "/pos/reports/sales" }, { label: "Session report", href: "/pos/sessions" }] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Registers", href: "/pos?registers=1" }, { label: "Customer screen slides", href: "/pos/slides" }] }] },
  ]),
  "/restaurant": { icon: "restaurant", color: "#e8590c", sections: [{ label: "Floor", href: "/restaurant" }, { label: "Kitchen", href: "/restaurant/kitchen" }, { label: "Menu setup", href: "/restaurant/menu" }] },
  "/retail": { icon: "retail", color: "#d9480f", sections: [{ label: "Price lists", href: "/retail" }, { label: "Barcodes", href: "/retail/barcodes" }, { label: "Promotions", href: "/retail/promos" }, { label: "Loyalty", href: "/retail/loyalty" }, { label: "Gift cards", href: "/retail/giftcards" }] },
  "/pharmacy": { icon: "pharmacy", color: "#0ca678", sections: [{ label: "Prescriptions", href: "/pharmacy" }, { label: "Medicines", href: "/pharmacy/medicines" }, { label: "Dispensing log", href: "/pharmacy/log" }] },
  "/chain": { icon: "chain", color: "#364fc7", sections: [{ label: "Franchise report", href: "/chain" }, { label: "Outlets", href: "/chain/outlets" }, { label: "Price pushes", href: "/chain/prices" }, { label: "Menus", href: "/chain/menus" }, { label: "Royalty invoices", href: "/chain/royalty" }] },
  "/interior": { icon: "interior", color: "#a0522d", sections: [{ label: "Projects", href: "/interior" }, { label: "Installments due", href: "/interior/due" }] },
  "/approvals": { icon: "approvals", color: "#2b8a3e", sections: [{ label: "Requests", href: "/approvals" }, { label: "Rules", href: "/approvals/rules" }] },
  "/portal": { icon: "billing", color: "#7a4fd0", sections: [{ label: "My invoices", href: "/portal" }] },
  "/purchase": withMenus("purchase", "#1f5bb8", [
    { label: "Orders", groups: [{ items: [
      { label: "All purchase orders", href: "/purchase" }, { label: "Requests for quotation", href: "/purchase?f=status:draft" }, { label: "Purchase orders", href: "/purchase?f=status:confirmed,status:received,status:done" }, { label: "Price requests", href: "/purchase/rfq" }, { label: "Suppliers", href: "/contacts" },
    ] }] },
    { label: "Products", groups: [{ items: [{ label: "Products", href: "/catalog/products" }, { label: "What to buy", href: "/purchase/suggestions" }] }] },
    { label: "Reporting", groups: [{ items: [
      { label: "Purchases", href: "/purchase/reports/month" }, { label: "Buyers", href: "/purchase/reports/buyer" }, { label: "Products", href: "/purchase/reports/product" }, { label: "Suppliers", href: "/purchase/reports/supplier" }, { label: "Supplier performance", href: "/purchase/reports/vendors" },
    ] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Supplier prices", href: "/purchase/prices" }, { label: "Units", href: "/catalog/units" }] }] },
  ]),
  "/sales": withMenus("sales", "#d6455d", [
    { label: "Orders", groups: [{ items: [
      { label: "All quotes and orders", href: "/sales" }, { label: "Quotations", href: "/sales?f=status:draft" }, { label: "Orders", href: "/sales?f=status:confirmed,status:delivered,status:done" }, { label: "Customers", href: "/contacts?role=customer" },
    ] }] },
    { label: "Products", groups: [{ items: [{ label: "Products", href: "/catalog/products" }] }] },
    { label: "Reporting", groups: [{ items: [
      { label: "Sales", href: "/sales/reports/month" }, { label: "Salespersons", href: "/sales/reports/salesperson" }, { label: "Products", href: "/sales/reports/product" }, { label: "Customers", href: "/sales/reports/customer" }, { label: "Commissions", href: "/sales/commissions" }, { label: "Pivot", href: "/sales?view=pivot" },
    ] }] },
    { label: "Configuration", groups: [{ items: [{ label: "Quotation templates", href: "/sales/templates" }, { label: "Credit", href: "/sales/credit" }, { label: "Targets", href: "/sales/targets" }, { label: "Commission plans", href: "/sales/commission-plans" }] }] },
  ]),
  "/billing": withMenus("billing", "#7a4fd0", [
    { label: "Customers", groups: [{ items: [{ label: "Customer invoices", href: "/billing?type=customer" }, { label: "Payments", href: "/billing/payments" }, { label: "Statements", href: "/billing/statements" }, { label: "Customers", href: "/contacts" }] }] },
    { label: "Vendors", groups: [{ items: [{ label: "Supplier bills", href: "/billing?type=supplier" }, { label: "Suppliers", href: "/contacts" }] }] },
    { label: "Reporting", groups: [
      { heading: "Partner reports", items: [{ label: "Who owes whom", href: "/billing/reports/aged" }, { label: "Follow-ups", href: "/billing/followups" }] },
      { heading: "Taxes", items: [{ label: "VAT", href: "/billing/reports/vat" }, { label: "Withholding", href: "/billing/reports/withholding" }] },
      { heading: "To bill", items: [{ label: "Delivered, not invoiced", href: "/billing/reports/to-invoice" }, { label: "Received, not billed", href: "/billing/reports/to-bill" }] },
    ] },
    { label: "Configuration", groups: [{ items: [{ label: "Taxes and terms", href: "/billing/settings" }, { label: "Payment services", href: "/billing/payment-services" }, { label: "FX revaluation", href: "/billing/revaluation" }] }] },
  ]),
  "/accounting": withMenus("accounting", "#0e7a8a", [
    { label: "Dashboard", href: "/accounting" },
    { label: "Customers", groups: [{ items: [
      { label: "Invoices", href: "/billing?type=customer" },
      { label: "Credit notes", href: "/billing?type=customer&f=kind:out_refund" },
      { label: "Payments", href: "/billing/payments?kind=in" },
      { label: "Batch payments", href: "/billing/payments/run?kind=in" },
      { label: "Follow-ups", href: "/billing/followups" },
      { label: "Statements", href: "/billing/statements" },
      { label: "Products", href: "/catalog/products" },
      { label: "Customers", href: "/contacts?role=customer" },
    ] }] },
    { label: "Vendors", groups: [{ items: [
      { label: "Bills", href: "/billing?type=supplier" },
      { label: "Refunds", href: "/billing?type=supplier&f=kind:in_refund" },
      { label: "Payments", href: "/billing/payments?kind=out" },
      { label: "Payment run", href: "/billing/payments/run?kind=out" },
      { label: "Products", href: "/catalog/products" },
      { label: "Vendors", href: "/contacts?role=supplier" },
    ] }] },
    { label: "Accounting", groups: [
      { heading: "Transactions", items: [{ label: "Journal entries", href: "/accounting/entries" }, { label: "Analytic items", href: "/accounting/analytic-items" }, { label: "Recurring entries", href: "/accounting/recurring" }] },
      { heading: "Management", items: [{ label: "Assets", href: "/assets" }, { label: "Loans", href: "/accounting/loans" }] },
      { heading: "Closing", items: [{ label: "Reconcile", href: "/accounting/reconcile" }, { label: "FX revaluation", href: "/billing/revaluation" }, { label: "VAT returns", href: "/accounting/tax-returns" }, { label: "Year end", href: "/accounting/year-end" }, { label: "Lock dates", href: "/accounting/settings" }] },
      { heading: "Regularization entries", items: [{ label: "Deferrals", href: "/accounting/deferrals" }] },
    ] },
    { label: "Review", groups: [
      { heading: "Control", items: [{ label: "Journal items", href: "/accounting/items" }, { label: "To review", href: "/accounting/items?review=1" }, { label: "Draft entries", href: "/accounting/entries?status=draft" }, { label: "Audit trail", href: "/accounting/audit" }, { label: "Journal audit", href: "/accounting/journal-audit" }] },
      { heading: "To bill", items: [{ label: "Delivered, not invoiced", href: "/billing/reports/to-invoice" }, { label: "Received, not billed", href: "/billing/reports/to-bill" }] },
      { heading: "Valuation", items: [{ label: "Inventory valuation", href: "/inventory/valuation" }, { label: "Unrealised currencies", href: "/billing/revaluation" }, { label: "Deferred revenues and expenses", href: "/accounting/deferrals" }] },
    ] },
    { label: "Reporting", groups: [
      { heading: "Statement reports", items: [{ label: "Balance sheet", href: "/accounting/reports/balance-sheet" }, { label: "Profit and loss", href: "/accounting/reports/profit-loss" }, { label: "Cash flow", href: "/accounting/reports/cash-flow" }, { label: "Executive summary", href: "/accounting/reports/summary" }, { label: "Depreciation schedule", href: "/assets/schedule" }] },
      { heading: "Audit reports", items: [{ label: "General ledger", href: "/accounting/reports/ledger" }, { label: "Trial balance", href: "/accounting/reports/trial-balance" }] },
      { heading: "Partner reports", items: [{ label: "Partner ledger", href: "/accounting/reports/partner" }, { label: "Customer statement", href: "/billing/statements" }, { label: "Aged receivable", href: "/billing/reports/aged?side=receivable" }, { label: "Aged payable", href: "/billing/reports/aged?side=payable" }] },
      { heading: "Taxes", items: [{ label: "VAT", href: "/billing/reports/vat" }, { label: "Withholding", href: "/billing/reports/withholding" }] },
      { heading: "Management", items: [{ label: "Invoice analysis", href: "/billing/reports/analysis?type=customer" }, { label: "Bill analysis", href: "/billing/reports/analysis?type=supplier" }, { label: "Analytic report", href: "/accounting/reports/analytic" }, { label: "Loans analysis", href: "/accounting/loans" }, { label: "Budget", href: "/accounting/budget" }] },
    ] },
    { label: "Configuration", groups: [
      { items: [{ label: "Settings", href: "/accounting/settings" }, { label: "Online payments", href: "/billing/payment-services" }] },
      { heading: "Accounting", items: [{ label: "Chart of accounts", href: "/accounting/accounts" }, { label: "Taxes", href: "/billing/settings#taxes" }, { label: "Journals", href: "/accounting/journals" }, { label: "Currencies", href: "/accounting/currencies" }, { label: "Fiscal positions", href: "/billing/settings#fiscal-positions" }, { label: "Account tags", href: "/accounting/accounts" }, { label: "Fiscal year", href: "/accounting/settings#fiscal-year" }, { label: "Cash rounding", href: "/billing/settings#cash-rounding" }] },
      { heading: "Analytic accounting", items: [{ label: "Tag categories", href: "/accounting/settings" }, { label: "Distribution models", href: "/accounting/analytic-models" }] },
      { heading: "Invoicing", items: [{ label: "Payment terms", href: "/billing/settings#payment-terms" }, { label: "Incoterms", href: "/accounting/incoterms" }, { label: "Bank rules", href: "/accounting/reconcile/rules" }] },
    ] },
  ]),
  "/imports": { icon: "imports", color: "#2b6cb0", sections: [{ label: "Letters of credit", href: "/imports" }, { label: "Landed costs", href: "/imports/costs" }] },
  "/coldstorage": { icon: "coldstorage", color: "#3a8fd8", sections: [{ label: "Contracts", href: "/coldstorage" }, { label: "Income per client", href: "/coldstorage/income" }] },
  "/fleet": { icon: "fleet", color: "#b45309", sections: [{ label: "Vans and profit", href: "/fleet" }, { label: "Trips", href: "/fleet/trips" }, { label: "Crew pay", href: "/fleet/crew" }] },
  "/assets": { icon: "assets", color: "#6b6b2a", sections: [{ label: "Fixed assets", href: "/assets" }, { label: "Depreciation schedule", href: "/assets/schedule" }] },
  "/coldchain": { icon: "coldchain", color: "#1b1740", sections: [{ label: "Reports", href: "/coldchain" }] },
  "/apps": { icon: "apps", color: "#5e5a75", sections: [{ label: "Apps", href: "/apps" }] },
  "/settings": withMenus("settings", "#5e5a75", [
    { label: "General Settings", href: "/settings" },
    { label: "Users and companies", groups: [{ items: [{ label: "Users", href: "/settings/users" }, { label: "Roles", href: "/settings/roles" }, { label: "Outlets and regions", href: "/settings/outlets" }] }] },
    { label: "Security", groups: [{ items: [{ label: "Sign-in policy", href: "/settings/policy" }, { label: "Field access", href: "/settings/field-rules" }, { label: "Activity log", href: "/settings/audit" }] }] },
    { label: "Technical", groups: [
      { heading: "Automation", items: [{ label: "Automation rules", href: "/settings/automation" }, { label: "Extra details", href: "/settings/fields" }, { label: "Background jobs", href: "/settings/jobs" }] },
      { heading: "Connections", items: [{ label: "API and webhooks", href: "/settings/api" }, { label: "Wording of emails", href: "/settings/mail" }, { label: "Outbox", href: "/settings/outbox" }] },
    ] },
    { label: "Appearance", href: "/settings/appearance" },
  ]),
};

export const FALLBACK: AppNav = { icon: "apps", color: "#5e5a75", sections: [] };

/** The app a pathname belongs to: the longest route that is a prefix of it. */
export function appForPath(path: string): string | null {
  let best: string | null = null;
  for (const r of Object.keys(APP_NAV)) {
    if ((path === r || path.startsWith(r + "/")) && (!best || r.length > best.length)) best = r;
  }
  return best;
}

/** Apps whose screens are shown inside another app's menus when that app is there too (invoicing lives inside accounting). */
export const HOSTED_IN: Record<string, string> = { "/billing": "/accounting" };
