# Feature specification: what a complete business system contains

This is the build list. It was made by walking the public ERP demo (a public demo of a leading ERP, the full menu tree of all 34 apps, read from the running system on 2026-10-16) and by reading the ERPNext source (`frappe/erpnext`: about 600 document types and about 200 reports across accounts, selling, buying, stock, manufacturing, CRM, projects, assets, support, maintenance, quality and subcontracting).

It describes **behaviour and structure only**. No code, wording, icons or artwork are copied from either product. ERPNext is GPL and parts of the ERP demo are proprietary, so every item below must be written from this description, not from their source.

API and option lists: [12-api-spec](12-api-spec.md), [api/](api/README.md) (165 resources) and [features/](features/sales.md) (600+ options as checklists).

Companion files: [10-screen-catalogue](10-screen-catalogue.md) lists the stages, buttons, tabs, fields and filters of each record screen; [11-design-system](11-design-system.md) describes how screens look and behave and which shared components to build first.

How to read it
- **Status** is what Meloo has today: `Done`, `Partial` (core exists, listed gaps remain) or `Missing`.
- **Priority**: `P1` = a business cannot run without it, `P2` = expected in a serious ERP, `P3` = nice to have.
- Each app lists: dashboard, menus, records, workflows, reports, settings, and what to build next. Names in `code font` are suggested table or module names inside Meloo's namespaces.
- A generator working from this file should take one app at a time, follow the rules in `CLAUDE.md` (RLS, composite FKs, manifest, bundles, translations) and add tests for every workflow.

---

## 0. How a complete system is shaped

Both products share the same skeleton. Meloo should too.

### 0.1 Every app has the same four top-level menus
1. **Operations**: the daily documents (orders, invoices, tickets).
2. **Products / Master data**: what the documents are about.
3. **Reporting**: analysis screens (list, pivot, graph).
4. **Configuration**: Settings (feature toggles), then the lookup tables (types, stages, reasons, templates).

Meloo's `APP_NAV` already follows this. Every new app must have all four, even if Reporting starts with one screen.

### 0.2 Every app opens on a dashboard of cards
the ERP's Accounting, Inventory, POS, Helpdesk, Payroll and Recruitment open on a grid of cards, one per journal, operation type, team or pipeline. A card shows: a title, one big action button ("3 To Validate"), two or three small counts that link to a filtered list (late, unpaid), and a tiny chart (bars by month, or a balance line). A strip of KPI figures sits above the cards (Invoices, Expenses, Cash, Receivable, Payable).

Build one reusable `DashboardCard` and `KpiStrip` and give each app a `dashboard.ts` that returns the cards. Every number is a link into the matching filtered list.

### 0.3 Every list, kanban and form works the same way
- **Views per record type**: list, form, kanban (cards in columns by stage), calendar, pivot, graph, map, timeline/gantt where relevant. A record type declares which it supports.
- **Search bar** with saved **Favorites**, **Filters** (draft, late, mine), **Group by** and free-text search over named fields.
- **Statusbar** on forms: the stages a document passes through, the current one highlighted, buttons for the allowed next steps.
- **Activity trail** (chatter): who changed what, notes, emails sent and received, attachments, followers.
- **Scheduled activities**: to-dos attached to a record (call, email, meeting) with a due date, shown on the user's home and as coloured clocks on kanban cards.
- **Tags, colours, priority stars, assignee avatars** on kanban cards.
- **Bulk actions** on selected list rows (archive, delete, assign, mass-edit a field), **export** and **import** with mapping.
- **Settings page** per app: a column of toggles and fields that switch features on (for example "Lots and serial numbers", "Multi-step routes"). Switching a feature on installs its optional tables and menus. Meloo's per-company module install is the same idea; add the toggle layer on top.
- **Multi-company and multi-warehouse switcher** in the top bar.
- **Keyboard**: command palette, `Alt` shortcuts for create, save, discard.

### 0.4 Cross-cutting platform features
| Feature | Status | Notes |
|---|---|---|
| Roles, record rules, field rules, audit log | Done | |
| Activity trail on records | Partial | Exists; add followers, internal notes and sent emails on the same timeline |
| Scheduled activities and activity plans | Missing | P1. Types (call, email, meeting, to-do), due dates, reminders, plans that create a series |
| Email in and out on records | Missing | P1. Outgoing templates exist; add incoming mail routing by alias (`sales@` creates a lead) |
| Discuss / internal chat and channels | Missing | P3 |
| Calendar and meetings | Missing | P2. Events with attendees, reminders, link to records, two-way sync via CalDAV later |
| Saved filters and favourites | Partial | P1. Per-user, shareable |
| Pivot and graph views on any list | Missing | P1. One generic component fed by a declared set of measures and dimensions |
| Spreadsheet-style dashboards (build your own) | Missing | P2. Saved boards of charts and numbers with share links |
| Automation rules (when X changes, do Y) | Missing | P1. Triggers on create, update, stage change, time-based; actions: update field, create activity, send email, call webhook |
| Server actions and scheduled actions | Partial | Jobs exist; expose as configurable scheduled actions |
| Approvals | Done | |
| Document templates and PDF layouts | Partial | P2. Choose header, footer, logo, colours per company |
| Digital signature (drawn or typed) | Partial | Typed name on quotes exists; add drawn and multi-signer documents |
| Barcode and QR scanning screens | Missing | P2 |
| Online payments (card gateways) | Missing | P2. Provider interface plus a test provider |
| Customer and vendor portal | Partial | Invoices and quotes done; add orders, tickets, delivery tracking, document upload |
| REST/JSON API, webhooks, tokens | Done | |
| Import and export | Done | |
| Multi-language and right-to-left | Partial | English and Bangla; add language packs loader |
| Mobile and offline | Partial | Till is offline-first; add a mobile shell for approvals, expenses, timesheets |

---

## 1. Accounting (the biggest app)

**Dashboard.** KPI strip: Invoices, Expenses, Cash, Receivable, Payable. One card per journal: Sales (new invoice, to validate, unpaid, late, bars by month), Purchases (upload bill, to validate, to pay, late), Bank (balance, outstanding payments, "9 to reconcile", balance line), Cash, POS closing, Tax returns (next due date), Expense, Salaries, Miscellaneous. A "set up your invoice layout" prompt for new companies.

**Menus (observed).**
- *Customers*: Invoices, Credit Notes, Payments, Products, Customers.
- *Vendors*: Bills, Refunds, Payments, Products, Vendors.
- *Accounting*: Journal Entries; Assets and Liabilities (Assets, Loans); Closing (Reconcile, Tax Returns, Lock Dates).
- *Review*: Control (Journal Items, Audit Trail, Journal Audit); Audit (Working Files, Annual Report); Inventory Valuation; Regularization entries (Unrealized Currencies, Deferred Revenues, Deferred Expenses); Purchases (Bills to Receive, Billed Not Received); Sales (Invoices To Be Issued, Invoiced Not Delivered).
- *Reporting*: Statements (Balance Sheet, Profit and Loss, Cash Flow, Depreciation Schedule); Ledgers (Trial Balance, General Ledger); Partner reports (Partner Ledger, Customer Statement, Aged Receivable, Aged Payable); Taxes and fiscal (Tax Report, Fiscal Report); Management (Invoice Analysis, Cashflow Analysis, Analytic Report, Executive Summary, Loans Analysis); country reports (US 1099).
- *Configuration*: Settings; Online Payments; Chart of Accounts, Taxes, Journals, Currencies, Fiscal Positions, Multi-Ledger, Checks, Depreciation Models, Return Types, Invoice Reminders; Payment Terms, Product Categories.

**Records (ERPNext cross-check).** Account, account category, journal entry (+ templates), payment entry (+ deductions, references), sales invoice, purchase invoice, POS invoice, opening invoice tool, bank, bank account, bank transaction (+ rules), bank guarantee, bank clearance, payment reconciliation, unreconcile payment, payment request, payment order, payment gateway account, payment terms (+ templates, schedules), mode of payment, tax category, tax rule, item tax template, tax withholding category and entries, sales and purchase tax templates, shipping rule, pricing rule, promotional scheme, coupon code, loyalty program, subscription and plans, dunning (+ types, letter text), budget (+ per account, monthly distribution), cost center (+ allocation), accounting dimension (+ filters), finance book, fiscal year, accounting period, period closing voucher, exchange rate revaluation, currency exchange settings, invoice discounting, cheque print template, share type, shareholder, share transfer, ledger merge, repost accounting ledger, ledger health monitor, process statement of accounts, chart of accounts importer.

| Capability | Status | Priority | What is missing |
|---|---|---|---|
| Chart of accounts, journals, ledger, period lock | Done | P1 | Account categories and ledger merge tool (P3) |
| Invoices, bills, credit and debit notes | Done | P1 | Recurring invoices as subscriptions (see Subscriptions) |
| Payments and allocation, batch payments | Done | P1 | Bank payment file export (SEPA/ACH/local), payment orders |
| Payment terms | Partial | P1 | Instalments (50% now, 50% in 30 days), early-payment discount, due-date rules (end of month) |
| Taxes, fiscal positions | Partial | P1 | Tax groups, withholding (TDS/TCS-style) with thresholds and entries, per-item tax templates, tax rules by territory |
| Multi-currency and revaluation | Done | P1 | Currency pegging, rate auto-fetch (P3) |
| Bank statements and reconciliation | Partial | P1 | Bank feeds/aggregators (P3), one entry to several bank lines, reconciliation rules (match by text, amount, partner), write-off model buttons |
| Cheques (print, track, clearance) | Missing | P2 | Cheque print templates, post-dated cheques, clearance dates |
| Deferred revenue and expenses | Missing | P2 | Spread an invoice line over months; monthly generated entries |
| Loans | Missing | P3 | Schedule, interest, payments |
| Assets and depreciation | Done | P2 | Asset sale and disposal gain/loss, depreciation models per category, value adjustment, repair log |
| Follow-ups (dunning) | Partial | P2 | Levels (first, second, final) with fees and wording per level |
| Customer statement (PDF, emailed monthly) | Missing | P1 | Process statement of accounts: schedule, filters, cost center |
| Budgets | Done | P2 | Budget against dimensions, monthly distribution, variance alerts |
| Cost centers and accounting dimensions | Partial | P2 | Arbitrary extra dimensions (project, branch, department) on every ledger line, filters by dimension, allocation percentages |
| Fiscal years and closing | Done | P1 | Closing balance snapshots for speed (P3) |
| Audit trail and journal audit report | Partial | P2 | Journal audit by journal, working files export for auditors |
| Ledger health tools | Missing | P3 | Repost ledger after a settings change, invalid-entry detector, general vs payment ledger comparison |
| Opening balances tool | Missing | P1 | Opening invoices by party, opening stock, opening trial balance import |
| Chart of accounts importer and country templates | Missing | P1 | Country packs: chart, taxes, fiscal positions, report layouts (start with Bangladesh, India, UK, US, EU) |
| Shares and shareholders | Missing | P3 | |
| Loyalty, coupons, pricing rules, promotional schemes | Partial | P2 | Rules engine shared by sales, web shop and till |
| Electronic invoicing (UBL, country formats) | Missing | P2 | |
| Cash rounding | Missing | P3 | |

**Reports (build each as a saved, filterable, exportable screen with drill-down to the entries).** Balance sheet, profit and loss, cash flow, trial balance (also per party and simple), general ledger, payment ledger, account balance, voucher-wise balance, partner ledger, customer and supplier ledger summary, aged receivable and payable (detail and summary), consolidated versions across companies, sales and purchase registers, item-wise registers, gross profit, profitability analysis, budget variance, financial ratios, deferred revenue and expense, bank reconciliation statement, bank clearance summary, cheques incorrectly cleared, delivered-not-billed, received-not-billed, billed-items-to-be-received, tax report, tax withholding details, payment period by invoice date, sales and purchase invoice trends, POS register, commission by sales partner, dimension-wise balances, custom financial statement (rows defined by formula).

**Build next.** (1) Instalment terms and early-payment discount. (2) Tax groups and withholding. (3) Reconciliation rules. (4) Customer statements. (5) Dimensions. (6) Deferred entries. (7) Opening balances. (8) Country packs. (9) Financial report builder (rows by account ranges and formulas).

---

## 2. Sales

**Dashboard (Sales).** Teams with this month's invoiced against target, quotations sent, orders to invoice, top products.

**Menus.** Orders (Quotations, Orders, Customers); Products (Products, Attributes, Pricelists); Reporting (Sales, Salespersons, Products, Customers); Configuration (Settings, Teams, Deliveries, Payments, Sales order templates, Headers and footers).

**Records.** Customer (+ credit limit, groups, territories, industry), quotation, sales order, order lines with sections and notes, product bundle, price list, pricing rule, sales team and members, sales partner (commission), delivery schedule, installation note, proforma invoice, sales forecast.

| Capability | Status | Priority | Missing |
|---|---|---|---|
| Quotations to orders, templates, optional lines, shareable accept link | Done | P1 | Drawn signature, online deposit payment |
| Price lists and promotions | Done | P1 | Rules by quantity breaks, customer group, date, brand |
| Discount approval | Done | P2 | |
| Sales teams, targets, commissions | Partial | P2 | Per-person monthly targets with progress done; teams, per-territory targets, commission on invoice or on payment still missing |
| Customer credit limit | Done | P1 | Per customer group |
| Product bundles (kits) | Partial | P2 | Kits that explode at delivery with stock of the parts |
| Margins on lines and orders | Partial | P2 | Order margin from cost at confirmation done; per-line margin and margin reports missing |
| Delivery methods and shipping rules | Missing | P2 | Rules by weight, country, amount; carrier integration later |
| Sales order status tracker | Partial | P1 | Delivered %, billed %, payment terms status |
| Blanket orders | Missing | P3 | |
| Upsell and cross-sell suggestions | Missing | P3 | |
| Reports | Partial | P1 | Sales analytics, orders analysis, item-wise history, customer acquisition and loyalty, quotation trends, lost quotations, inactive customers, pending orders to purchase, customer-wise price, territory sales |

---

## 3. CRM

**Dashboard / pipeline.** Kanban of opportunities by stage with expected revenue per column, probability, colour-coded activity clocks, drag to change stage, a "Won" ribbon and "Lost" with reason. Stats: revenue won, conversion rate, activities due.

**Menus.** Sales (My Pipeline, My Activities, My Quotations, Teams, Customers); Reporting (Forecast, Pipeline, Leads, Activities); Configuration (Settings, Sales Teams, Activity Types, Activity Plans, Stages, Tags, Lost Reasons, Lead Mining).

**Records.** Lead, opportunity (items, type, sales stage, lost reasons), prospect (company grouping leads and opportunities), campaign (+ email schedule), contract (+ templates, fulfilment terms), competitor, market segment, appointment slots and booking settings, CRM notes.

**Workflows.** Lead (unqualified) -> convert -> opportunity in a stage -> quotation -> won or lost with reason. Assignment rules (round robin by team, by domain such as country or size). Lead scoring by rules. Duplicates detection on email and phone. Email alias on a team creates leads. Convert-to-ticket not needed.

**Everything is Missing; build as P1.** Tables: `crm_team`, `crm_stage`, `crm_lead` (is_opportunity flag), `crm_lost_reason`, `crm_tag`. Add the activity engine from section 0.4 first. Reports: pipeline analysis by stage and by owner, lead conversion time, first-response time, lost opportunities, owner efficiency, campaign efficiency, forecast by expected close month.

---

## 4. Contacts and customers

**Menus.** Contacts; Configuration (Tags, Industries, Countries, States, Cities, Country groups).

**Status.** Partial (`contacts`). Add: company with child contacts and addresses (invoice, delivery, other), tags, industry, salesperson, payment terms, credit limit, customer/vendor flags with separate receivable and payable accounts, bank accounts, tax ID validation, merge duplicates, map link, linked users for the portal, birthday/anniversary, parent-child hierarchy, "smart buttons" on the form (open orders, invoices, tickets, meetings with counts).

---

## 5. Purchase

**Menus.** Orders (Requests for Quotation, Purchase Orders, Purchase Agreements, Vendors); Products; Reporting (Purchase); Configuration (Settings, Vendor Pricelists, Attributes, Categories, Units and Packagings).

**Records.** Supplier (+ groups, scorecards), request for quotation (+ per-supplier answers), supplier quotation, purchase order, material request, purchase receipt, landed cost voucher, purchase invoice, subcontracting order.

| Capability | Status | Priority | Missing |
|---|---|---|---|
| RFQ, compare quotes, purchase orders, receipts, bills | Done | P1 | |
| Reorder suggestions | Done | P1 | |
| Vendor price lists with quantity breaks and validity | Partial | P1 | |
| Purchase agreements (blanket orders, call-offs) | Missing | P2 | |
| Material requests (internal request that becomes RFQ, transfer or manufacture) | Missing | P2 | |
| Three-way match (order, receipt, bill) with tolerance | Partial | P2 | |
| Supplier scorecards (on-time, quality, price variance) | Missing | P3 | |
| Reports | Partial | P1 | Purchase analytics, order trends, procurement tracker, requested items to order and receive, supplier quotation comparison, item-wise purchase history |

---

## 6. Inventory and warehouse

**Dashboard.** One card per operation type (Receipts "10 To Receive", Delivery Orders "40 To Deliver" with waiting and late, Manufacturing, POS Orders), each with a bar chart by day and counts of late and waiting.

**Menus.** Overview; Operations (Transfers: Receipts, Deliveries, Manufacturings; Adjustments: Physical Inventory, Scrap; Procurement: Replenishment); Products (Products, Lots/Serial Numbers); Reporting (Stock, Moves History, Moves Analysis, Returns); Configuration (Settings, Warehouses, Operation Types, Categories, Attributes, Units and Packagings, Delivery Methods, Printers).

**Records.** Item (+ variants, attributes, barcodes, defaults per company, suppliers, reorder, customer item codes, alternatives, manufacturers, tax), item group, unit and conversions, warehouse (+ types), bin (stock by location), stock entry (+ types: receipt, issue, transfer, manufacture, repack), stock ledger, batch, serial number, serial-and-batch bundle, delivery note, purchase receipt, pick list, packing slip, shipment (+ parcels), delivery trip and stops, putaway rule, quality inspection (+ templates, parameters), stock reconciliation, stock reservation, landed cost, repost valuation, inventory dimension, price list and item price, customs tariff.

| Capability | Status | Priority | Missing |
|---|---|---|---|
| Locations, lots, expiry, serials, counts, valuation, landed cost, reorder | Done | P1 | |
| Multi-warehouse and inter-warehouse transfers | Partial | P1 | Transfer in two steps (send, receive) with "in transit" location |
| Operation types and routes (one-step, two-step, three-step receive and ship) | Missing | P1 | Pick, pack, ship; configurable per warehouse |
| Putaway and removal strategies (FIFO, LIFO, FEFO, closest) | Missing | P2 | |
| Packages, pallets, packing slips | Missing | P2 | |
| Scrap | Partial | P2 | Scrap orders with reason and valuation entry |
| Returns | Partial | P2 | Return wizard from a delivery or receipt |
| Reservations | Missing | P2 | Reserve stock for an order; show reserved vs available |
| Delivery trips and drivers | Partial | P3 | (fleet exists) tie to deliveries |
| Quality inspection on receipts and production | Missing | P2 | Templates with readings, accept/reject, hold stock |
| Stock valuation methods (FIFO, moving average, standard) | Partial | P2 | Average done; add FIFO layers and standard cost |
| Barcode app | Missing | P2 | Scan to receive, pick, count |
| Reports | Partial | P1 | Stock balance, stock ledger, stock ageing, projected quantity, item shortage, batch-wise balance, serial ledger, reserved stock, delayed orders, warehouse-wise balance and value, stock vs account value comparison, item-wise consumption, COGS by item group |

---

## 7. Manufacturing

**Menus.** Overview; Operations (Manufacturing Orders, Work Orders, Unbuild Orders, Scrap); Planning (work-order planning board, kanban, employee planning); Products (Products, Bills of Materials, Lots/Serial); Reporting (Work Orders, Overall Equipment Effectiveness, Production Analysis); Configuration (Work Centers, Operations). Companion app **Shop Floor**: tablet screen per work centre showing the work orders to run, timers, instructions, quality checks, components consumed.

**Records.** Bill of materials (+ items, operations, scrap, secondary products; multi-level, versioned, with costing), routing, operation, workstation (+ types, working hours, operating costs), work order, job card (time logs, per operation), production plan (from sales orders and forecasts), master production schedule, sales forecast, material request plan, downtime entry, unbuild/disassembly, BOM creator, BOM update tool (replace a component everywhere), plant floor view, subcontracting BOM and orders.

**Workflows.** Plan -> manufacturing order -> reserve components -> work orders per operation -> start/pause/finish with time -> consume -> produce -> quality check -> receive finished goods -> post cost (materials + labour + overhead) to stock valuation. Backflush or manual consumption. By-products. Process loss.

**Everything is Missing; P2.** Start with BOM (single and multi-level), manufacturing order consuming components and producing a product with cost roll-up, then work centres and operations, then planning. Reports: BOM explorer, BOM stock analysis, work order summary, production analytics, downtime analysis, OEE, process loss, material requirements, cost of poor quality, job card summary.

**Subcontracting** (ERPNext, also in ERP). Send components to a vendor, receive finished goods, bill the service. Missing; P3.

---

## 8. Point of sale, restaurant, kitchen

Status: Done for the core (see `docs/08-feature-comparison.md`). Dashboard of registers with last closing and sales. Menus observed: Dashboard; Orders (Orders, Sessions, Payments, Preparation Display, Customers); Products (Products, Combo Choices, Pricelists); Reporting (Orders, Sales Details, Session Report, Preparation Time); Configuration (Settings, Payment Methods, Presets, Printers, Coins/Bills, Floor Plans, Note Models, Preparation Stages, Categories, Attributes, Tags, Courses, third-party delivery platforms).

Gaps to close: split bill by item, refunds back onto a gift card or points, **presets** (eat in, take away, delivery with its own pricelist, fiscal position and default customer), **courses** (starters, mains, desserts fired in turn), **combo choices** (a meal with choices per slot), **coins and bills** (cash count at closing by denomination), **preparation display** screens per station with stages and timing report, **self-order kiosk and QR table ordering** (P2), delivery-platform integrations (P3), customer display with ads (P3), cash in/out reasons, tips, rounding.

---

## 9. Subscriptions and recurring billing (Partial, P2: plans, subscriptions, scheduled invoicing, MRR done)

Menus: Subscriptions (Subscriptions, Quotations, To Renew, Upsells, Customers); Products; Reporting (Subscriptions, Retention, MRR Breakdown, MRR Timeline); Configuration (Recurring Plans, Quotation Templates, Close Reasons).

Records: plan (monthly, yearly, every N), subscription (lines, next invoice date, status: draft, in progress, paused, closed), renewal and upsell quotes, close reason. Job generates invoices on schedule; payment tokens charge automatically when an online provider exists. Reports: MRR, churn, retention cohort, ARPU.

---

## 10. Rental (Missing, P3)

Rentable products with time-based prices, pickup and return, availability schedule (Gantt), late fees, deposit, stock reserved by period. Menus: Orders, Schedule, Products, Reporting, Configuration.

---

## 11. Projects, timesheets, planning

**Project menus.** Projects; Tasks (My, All); Reporting (Tasks Analysis, Customer Ratings, Margins, Forecast Margins); Configuration (Projects, Templates, Roles, Tags, Activity types and plans). **Timesheets**: My, All, To Validate, Assistant, reports by employee, project, task, billing type. **Planning**: schedule by resource, role, project, sales order; map; analysis; shift templates.

**Records.** Project (+ type, template, users, update/status posts), task (+ type, dependencies, subtasks, recurring, stages, planned hours, deadline, priority), timesheet and detail rows (activity type, billing and costing rate), activity cost, planning slots with roles and resources, milestone, customer rating.

**Workflows.** Sale of a service creates a project/task automatically; hours logged bill the customer (time and materials) or count against a fixed price; margins computed from cost rate; timers on tasks; timesheet approval by week.

Status: Missing. P2. Order: project and task kanban -> timesheets with timer and weekly grid -> billing from timesheets -> planning board -> margins.

---

## 12. Helpdesk and support (Missing, P2)

Menus: Overview (team cards: open tickets, urgent, SLA failing, average rating); Tickets (My, All); Reporting (Tickets Analysis, SLA Status, Customer Ratings); Configuration (Teams, SLA Policies, Canned Responses).

Records: ticket (channel, priority, type, stage, assignee, customer, linked order or serial), team with assignment method (manual, round robin, balanced), SLA policy (target time per priority and stage, pause on waiting statuses, working calendar), canned responses, warranty claim, issue types, rating after close, first-response time. Email alias creates tickets; portal shows ticket thread. Reports: first response time, resolution time, SLA hit rate, volume by hour.

Related ERPNext: maintenance schedule and visit (planned service for sold equipment) and warranty tracking by serial number. P3.

---

## 13. Website, shop, blog, live chat (Missing, P3 for the builder, P2 for the shop)

Menus: Site (Homepage, Menu editor, Pages, Blog posts, Events, Jobs, SEO, redirects, HTML/CSS); eCommerce (Shop, Orders, Customers, Products, Pricelists, Categories, Attributes, Ribbons); Reporting (Analytics, eCommerce, Online Sales, Visitors, Page Views); Configuration (Payments, Deliveries, Blog).

Build a **shop** first: public catalogue from products, cart, checkout with delivery method and payment provider, guest or account, order appears in Sales, stock reserved, confirmation email, customer portal order history. A page builder is out of scope for years; ship a theme with editable sections instead.

---

## 14. Email marketing, events, social (Missing, P3)

Email marketing: mailings to lists or dynamic filters, templates, A/B subject, tracking (sent, opened, clicked, bounced, unsubscribed), blacklist, opt-out reasons, link tracker. Events: event with tickets, registrations, questions, check-in desk (QR), tracks and talks, sponsors, revenue report. Needs the mail engine from section 0.4.

---

## 15. Documents, knowledge, sign (Missing, P2)

- **Documents**: folders and tags, upload and preview, link to records, workflows (send to accounting, create bill from a scanned PDF), shares with expiry, spreadsheet templates. Build on the existing files module.
- **Knowledge**: wiki articles in a tree, favourites, templates, embed record views, permissions per article.
- **Sign**: upload a PDF, place signature fields (signature, initials, text, date, checkbox), choose signers and order, send link, audit trail and completed certificate PDF.

---

## 16. Human resources (Missing, P2 as a block)

**Employees.** Directory (cards), departments, org chart, employee form (job, manager, work location, schedule, private info, bank, emergency contact, documents), skills (types and levels), certifications, training and attendances, onboarding and offboarding checklists, departure reasons. Reports: headcount, skills inventory.

**Recruitment.** Job positions (+ tags), applications on a kanban by stage, source tracking, offers, refuse reasons, talent pools, interview scheduling, job boards, hiring velocity, source and team reports, "hire" converts to employee and contract.

**Time off.** Request, approval by manager and HR, types (paid, sick, unpaid; with or without allocation), allocations and accrual plans, company holidays, mandatory days, balance report, calendar overview.

**Attendance** (not in the demo, in ERPNext): check in/out, kiosk, overtime.

**Payroll.** Contracts and templates, structure types, salary structures with rules (formula per rule: basic, allowances, deductions, tax slabs) and rule parameters, payslips and pay runs (batch), inputs (overtime, bonuses), working days and leave integration, benefits, loan and advance recovery, journal entry posting, payslip PDF emailed, country reports (tax and social-security forms), audit trail, dashboard with warnings (missing bank account, contract ending). Salary calculator for offers.

**Expenses.** Employee submits expenses with photo of receipt, categories (expense products) with unit price or per-km, report by employee, manager approval, accounting posts and reimburses (batch payment), re-invoice to customer, analytics.

Build order: employees and departments -> time off -> expenses -> attendance -> payroll -> recruitment.

---

## 17. Assets, maintenance, quality, fleet

- **Assets**: done (see Accounting). ERPNext adds asset capitalization from stock items, asset maintenance teams and tasks, movement between locations and custodians, repairs with consumed items and linked bills, shift-based depreciation.
- **Maintenance** (equipment): equipment list, maintenance requests (corrective, preventive) on a kanban, calendar of schedules, teams, MTBF/MTTR reports. P3.
- **Quality management**: quality goals with objectives and reviews, procedures with steps, meetings with agenda and minutes, non-conformance, corrective/preventive actions, feedback templates. P3.
- **Fleet**: done as a vertical.

---

## 18. Other apps seen in the demo

Dashboards (custom boards with sections and share links; P2), Appointments (bookable slots per staff or resource, online booking page, reminders, questions; P3), To-do (personal tasks; P2 via activities), Apps store (module install screen; Meloo has the install CLI and settings screen), Studio-like customization (custom fields exist; custom views and automation are P2), IoT box and printers (P3), Consolidation across companies (P3), Fiscal localizations per country (P1 for target markets), e-signature, VoIP, SMS marketing (P3).

---

## 19. Build order

Do these in this sequence; each unlocks the next and each is a self-contained slice with tests.

1. **Platform**: scheduled activities and plans; saved filters and favourites; generic pivot and graph on lists; dashboard card and KPI strip components; automation rules.
2. **Finance depth**: instalment terms, early-payment discounts, tax groups and withholding, reconciliation rules, customer statements, dimensions, deferred entries, opening balances, country packs.
3. **CRM** (leads, pipeline kanban, teams, lost reasons, forecast) with email-to-lead.
4. **Sales depth**: credit limit, margins, teams and targets, commissions, kits, delivery methods.
5. **Inventory depth**: operation types with multi-step routes, putaway, reservations, packages, quality checks, FIFO and standard costing, barcode screens.
6. **Projects, timesheets, billing from time**, then **planning**.
7. **HR block**: employees, time off, expenses, attendance, payroll, recruitment.
8. **Manufacturing**: BOM, manufacturing orders, work centres, planning, shop floor.
9. **Helpdesk with SLA**, **subscriptions**, **documents and sign**.
10. **Online shop** and **customer portal v2**, **email marketing**, **events**.
11. **Rental, subcontracting, maintenance, quality management**, the rest.

## 20. Definition of done for one app

- Four top-level menus and a dashboard of cards, all numbers clickable.
- List, form and (where it makes sense) kanban, with search, filters, group-by and favourites.
- Statusbar and the allowed transitions, enforced in the service and the database.
- Activity trail entries for every change; scheduled activities available.
- Reports listed above with drill-down, CSV and PDF export.
- Roles in the manifest, record rules, field rules for cost and personal data.
- Accounting postings (if money moves) through `postSystemEntryTx`, tested for balance.
- Bangla translations, bundles updated, demo data seeded, tests passing, `docs/08-feature-comparison.md` updated.
