# Screen spec taken from the ERP demo

Source: a live walk of `a public demo of a leading ERP` (version saas-19.5), reading the menu tree and the view definitions (list columns, search filters, form buttons, tabs, smart buttons) of every screen. This is the target for how Meloo screens are organised and designed. Inventory is specified in full; the other apps' menu trees are in section 4 and get the same treatment when each app is redone (one app at a time, Inventory first).

## 1. Shell rules (apply to every app)

1. **Top bar**: app launcher button, app name, then the app's menus left to right, then (right) search, theme, user. In ERP the menus are `Overview, Operations, Products, Reporting, Configuration`; every app ends with `Reporting` and `Configuration`.
2. **Menus are dropdowns.** A menu with children opens a panel. Inside the panel, children that have their own children become small grey group headings (for example `Transfers`, `Adjustments`, `Procurement` under Operations) and the leaves under them are links. A menu with no children is a direct link (`Overview`).
3. **Control panel** on every list: breadcrumb (screen name plus a `⋮` actions menu) on the left, a wide rounded search box in the middle with a filter dropdown (Filters, Group By, Favourites), the pager and view switcher on the right.
4. **Overview** is a kanban of cards, one per operation (Receipts, Delivery Orders, Manufacturing, PoS Orders). Each card: coloured title, a primary count button (`10 To Receive`), small figures on the right (`Late 10`, `Waiting 18`, `Backorders`), a mini bar chart along the bottom, a `⋮` menu for settings.
5. **Documents** (transfers, orders) have a status bar (Draft › Waiting › Ready › Done) in the form header, primary action buttons in the header (`Validate`, `Mark as To Do`, `Check availability`), smart buttons in a row under it (Returns, Scraps, Traceability), tabs for lines and extra information, and a chatter on the right or below.
6. **Reports** open in pivot, graph or list with measures; each has the same control panel.
7. **Configuration** holds settings, masters and rule tables, grouped (`Warehouse Management`, `Products`, `Delivery`).

## 2. Inventory: menu tree

```
Overview
Operations
  Transfers:   Receipts · Deliveries · Manufacturings
  Adjustments: Physical Inventory · Scrap
  Procurement: Replenishment
Products:      Products · Lots / Serial Numbers
Reporting:     Stock · Moves History · Moves Analysis · Returns
Configuration: Settings
  Warehouse Management: Warehouses · Operation Types
  Products:             Categories · Attributes · Units & Packagings
  Delivery:             Delivery Methods
```

Meloo mapping (names stay Meloo's plain words; structure follows ERP):

| ERP | Meloo route | State |
|---|---|---|
| Overview | `/inventory` (cards) | built in this slice |
| Receipts | `/inventory/receipts` | built in this slice (all receipts with status) |
| Deliveries | `/inventory/deliveries` | built in this slice |
| Manufacturings | `/manufacturing` | exists |
| Physical Inventory | `/inventory/counts` | exists; add filters To Count, To Apply, Negative stock |
| Scrap | `/inventory/move` (issue to scrap) | partial; own list later |
| Replenishment | `/inventory/reorder` | exists |
| Products | `/catalog/products` | exists |
| Lots / Serial Numbers | `/inventory/lots` | built in this slice |
| Stock | `/inventory/stock` | moved here from `/inventory` |
| Moves History | `/inventory/history` | exists |
| Moves Analysis | pivot on history | later |
| Returns | filter on receipts and deliveries | later |
| Warehouses, Operation Types | `/inventory/locations` | partial; warehouses and operation types later |
| Categories, Attributes, Units | `/catalog/*` | exists in Catalog |
| Delivery Methods | missing | later (sales depth) |

## 3. Inventory: screen designs

**Overview card (stock.picking.type kanban).** Fields: name, `count_picking_ready` (primary button `N To Process`), `count_picking_waiting`, `count_picking_late`, `count_picking_backorders`, favourite star, colour. Search: name, warehouse; filters Favourites, Archived, Operation Category, Warehouse.

**Transfers list (stock.picking).** Columns: priority star, reference, contact, responsible, scheduled date, availability, deadline, effective date, source document, backorder of, carrier, tracking ref, weight, operation type, company, status badge. Filters: To Do, My Transfers, Starred, Draft, Waiting, Ready, Receipts, Deliveries, Internal, Late, Today, Tomorrow, Late Availability, Backorders, My Activities, Warnings. Group by: Status, Scheduled Date, Source Document, Operation Type.
Form: header buttons `Mark as To Do`, `Check Availability`, `Validate`, `Print`, `Return`, `Cancel`, `Lock/Unlock`; status bar Draft › Waiting › Ready › Done; smart buttons Returns, Scraps, Product Moves, Traceability; fields Contact, Operation type, Source and destination location, Scheduled date, Deadline, Effective date, Source document; tabs `Operations` (lines: product, demand, quantity done, unit, lot), `Additional Info` (carrier, tracking, weight, responsible, shipping policy), `Note`.

**Physical Inventory (stock.quant list, editable in place).** Columns: location, storage category, product, category, lot/serial, on hand, counted quantity, difference, reserved, available, unit, value. Filters: My Counts, Internal Locations, Transit, To Count, To Apply, Conflicts, Negative Stock. Buttons: `Apply All`, `Request a Count`, `Set`, `Clear`.

**Replenishment (orderpoint list, editable).** Columns: product, on hand, forecast, route, vendor, trigger (manual or auto), min, max, multiple, to order. Filters: Manual, Automatic, To Reorder, Not Snoozed. Buttons: `Order Once`, `Snooze`, `Automate order`.

**Lots / Serial Numbers.** List: product, lot number, internal reference, created on, expiry. Form: product, number, reference, quantity on hand, value, with smart buttons to Sales, Purchases, Transfers, Scraps. Filters: At Customer, On Hand.

**Product form (inventory side).** Smart buttons: On Hand, Forecasted, In/Out, Min/Max, Used In (BoM), Sales, Purchases. Tabs: General Information, Attributes & Variants, Sales, Purchase, Inventory (operations: routes, logistics: weight and volume, traceability: tracking by lot or serial, counterpart locations, descriptions for receipts and deliveries), Accounting.

**Stock report (stock.product).** Columns: reference, image, name, variant, price, cost, barcode, HS code, country of origin, forecast, unit, volume, weight. Kanban cards show on-hand quantity.

**Moves History (stock.move.line).** Columns: date, reference, product, lot, from, to, contact, owner, quantity, unit, status, user. List, kanban, pivot. Filters: To Do, Done, Incoming, Outgoing, Internal, Manufacturing, Scrapped, Last 30 days, Last 3 months, Inventory Adjustments. Group by: Product, Status, Date, Transfers, Location, Category, Carrier.

**Locations (stock.location).** Columns: full name, type (Internal, Customer, Vendor, Inventory loss, Production, Transit), empty, company. Form: parent, type, barcode, replenish location, cyclic count frequency, removal strategy, valuation account. Filters: Internal, Customer, Vendor, Empty, Archived.

**Settings.** Warehouse: storage locations, multi-step routes, storage categories, packages, lots and serials, expiration dates, consignment, barcode, delivery methods, packagings, putaway.

## 4. Menu trees of the other apps (target structure)

Each app gets the same shell: menus left to right, groups inside dropdowns, `Reporting` and `Configuration` last.

- **Sales**: Orders (Quotations, Orders, Customers) · Products (Products, Attributes, Pricelists) · Reporting (Sales, Salespersons, Products, Customers) · Configuration (Settings, Teams, Deliveries, Payments, Sales Orders: Templates, Headers/Footers)
- **CRM**: Sales (My Pipeline, My Activities, My Quotations, Teams, Customers) · Reporting (Forecast, Pipeline, Leads, Activities) · Configuration (Settings, Sales Teams, Activities: Types, Plans; Pipeline: Stages, Tags, Lost Reasons; Lead Generation)
- **Purchase**: Orders (Requests for Quotation, Purchase Orders, Purchase Agreements, Vendors) · Products · Reporting (Purchase) · Configuration (Settings, Vendor Pricelists, Products: Attributes, Categories, Units & Packagings)
- **Accounting**: Dashboard · Customers (Invoices, Credit Notes, Payments, Products, Customers) · Vendors (Bills, Refunds, Payments, Products, Vendors) · Accounting (Transactions: Journal Entries; Assets & Liabilities: Assets, Loans; Closing: Reconcile, Tax Returns, Lock Dates) · Review (Control: Journal Items, Audit Trail, Journal Audit; Audit; Inventory valuation; Regularization: Unrealized Currencies, Deferred Revenues, Deferred Expenses; Purchases: Bills To Receive, Billed Not Received; Sales: Invoices To Be Issued, Invoiced Not Delivered) · Reporting (Statements: Balance Sheet, Profit and Loss, Cash Flow, Depreciation Schedule; Ledgers: Trial Balance, General Ledger; Partner: Partner Ledger, Customer Statement, Aged Receivable, Aged Payable; Taxes: Tax Report, Fiscal Report; Management: Invoice Analysis, Cashflow Analysis, Analytic Report, Executive Summary, Loans Analysis) · Configuration (Settings, Online Payments, Accounting: Chart of Accounts, Taxes, Journals, Currencies, Fiscal Positions, Multi-Ledger, Checks, Depreciation Models, Return Types, Invoice Reminders; Invoicing: Payment Terms, Product Categories)
- **Manufacturing**: Overview · Operations (Manufacturing Orders, Work Orders, Unbuild Orders, Scrap) · Planning (Work Orders: Planning, Kanban; Employees) · Products (Products, Bills of Materials, Lots/Serial Numbers) · Reporting (Work Orders, OEE, Production Analysis) · Configuration (Settings, Work Centers, Operations)
- **Project**: Projects · Tasks (My Tasks, All Tasks) · Reporting (Tasks Analysis, Customer Ratings, Margins, Forecast Margins) · Configuration (Settings, Projects, Templates, Roles, Tags, Activity Types, Plans)
- **Timesheets**: Timesheets (My, All) · Assistant · To Validate · Reporting (By Employee, Project, Task, Billing Type) · Configuration
- **Planning**: Schedule (By Resource, Role, Project, Sales Order) · Maps · My Planning · Reporting · Configuration (Employees, Materials, Roles, Shift Templates, Products)
- **Helpdesk**: Overview · Tickets (My, All) · Reporting (Tickets Analysis, SLA Status, Customer Ratings) · Configuration (Teams, SLA Policies, Canned Responses)
- **Employees**: Management · Directory · Departments · Learning · Reporting (Headcount, Skills) · Configuration (Employee: Onboarding, Types, Work Locations, Departure Reasons, Skill Types; Time Management: Working Schedules, Time Types; Recruitment: Job Positions, Contract Templates)
- **Recruitment**: Applications (By Job Positions, Talent Pools, All, Offers) · Reporting (Applications, Sources, Hiring Velocity, Team Performance, Offers) · Configuration (Job Positions, Applications: Degrees, Refuse Reasons, Tags, Contracts, Job Boards)
- **Time Off**: My Time (Days Off, Requests) · Overview · Management (Time Off, Allocations) · Reporting (by Employee, by Type, Balance) · Configuration (Time Types, Accrual Plans, Company Holidays, Mandatory Days)
- **Payroll**: Dashboard · Employees (Employees, Salary Calculator) · Time Offs · Payslips (Payslips, Pay Runs) · Reporting · Configuration (Contracts, Time Management, Salary: Benefits, Premium Pay, Structure Types, Structures, Rules, Rule Parameters)
- **Expenses**: My Expenses (My Expenses, To Process) · Reporting (Expenses Analysis) · Configuration (Settings, Expense Products)
- **Point of Sale**: Dashboard · Orders (Orders, Sessions, Payments, Preparation Display, Customers) · Products (Products, Combo Choices, Pricelists) · Reporting (Orders, Sales Details, Session Report, Preparation Time) · Configuration (Settings, Payment Methods, Presets, Printers, Coins/Bills, Floor Plans, Note Models, Preparation Stages, Products)
- **Subscriptions**: Subscriptions (Subscriptions, Quotations, To Renew, Upsells, Customers) · Products · Reporting (Subscriptions, Retention, MRR Breakdown, MRR Timeline) · Configuration (Recurring Plans, Quotation Templates, Close Reasons)
- **Documents / Knowledge / Sign / Calendar / Contacts / Discuss / Dashboards**: as in the menu export; Documents has Documents and Configuration (Spreadsheet Templates, Tags, Groups); Sign has Documents (My, All), Templates, Reports, Configuration; Contacts has Contacts and Configuration (Tags, Industries, Localization).
- **Website, Email Marketing, Events, Rental, Appointments**: not built; see `13-gap-analysis.md`.

## 5. Rollout

Done so far: shell dropdown menus; Inventory (overview cards, receipts, deliveries, lots); Sales (menus, reports by month, salesperson, product, customer); Purchase (menus, search and filters, reports by month, buyer, product, supplier); CRM (forecast, pipeline, leads, salespersons, won and lost), Projects (tasks analysis, timesheet reports), Helpdesk (tickets analysis by team, stage, agent, channel, priority) and People (headcount, time off, hours worked and overtime) each have a Reporting menu; Manufacturing has work centres, operations, work orders and reports; Payroll (payslip analysis) and Recruitment (applicant analysis) have Reporting menus; Accounting adds Journal items and an Executive summary. Billing has the menu structure only. Still to bring to the full pattern: forms with status bar and smart buttons, Reporting menus for CRM, Projects, Helpdesk, HR, and the missing screens listed in `13-gap-analysis.md`.

1. Shell: grouped dropdown menus (this slice).
2. Inventory (this slice), then Sales, Purchase, Accounting, CRM, Manufacturing, Project, HR set, Helpdesk, POS, rest.
3. For each app: restructure menus to the tree above, add the Overview and Reporting entries, bring list screens to the control-panel pattern (search, filters, group by, pager), forms to status bar plus smart buttons plus tabs, and add the missing filters listed above.
