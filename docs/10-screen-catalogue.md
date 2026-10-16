# Screen catalogue: the records, stages, buttons, tabs and filters of a complete system

Read from the live ERP demo's own screen definitions on 2026-10-16 (the form, list and search layouts of about 60 record types), then cleaned: technical and hidden fields were dropped, and only what a person sees is listed. It is a **behavioural description**, not a copy of anyone's code or wording. Use it with `09-feature-spec.md` (what each app contains) and `11-design-system.md` (how screens look and behave).

Each entry gives:
- **Stages**: the status bar, left to right. Build these as an enum plus allowed transitions.
- **Buttons**: header actions. Show only the ones valid for the current stage.
- **Stat buttons**: counters at the top right of the form that open a filtered list of related records.
- **Tabs**, **Fields**, **List columns**, **Filters** (the quick filters in the search box).

Fields in `[brackets]` are fixed choice lists.

---

## Selling

### Quotation / sales order
- Stages: Quotation > Quotation Sent > Sales Order > Cancelled. Separate **delivery status** [Not delivered | Started | Partially | Fully delivered] and **invoice status** [Nothing to invoice | To invoice | Fully invoiced | Upselling opportunity].
- Buttons: Confirm, Send by email, Preview (customer view), Create invoice (regular, down payment percent or fixed), Cancel, Set to quotation, Lock/Unlock, Create alternative, Upsell, Renew (subscriptions), Ship.
- Stat buttons: Delivery orders, Invoices, Projects, Tasks, Hours recorded, Purchase orders generated, Manufacturing orders, Meetings, Payments (transactions), Renewals, Upsells.
- Header fields: Customer, invoice address, delivery address, quotation template, expiration, order date, pricelist, payment terms, promised delivery.
- Lines grid: Description, Quantity, Unit, Delivered, Invoiced, Unit price, Taxes (chips), Discount %, Amount. Below the grid: **Add line, Add section, Add note, Catalogue** (browse and tap products). Sections have subtotals. Optional products shown to the customer. Totals block: untaxed, each tax, total, **Tax excl./Tax incl.** toggle; a Discount helper button.
- Tabs: Order lines, Quote builder (cover pages, product pages), Other info, Notes.
- Other info: salesperson, sales team, company, customer reference, tags, online signature required, online payment (prepayment %), delivery method, warehouse, shipping policy, incoterm, fiscal position, analytic/project, source document, campaign, medium, source.
- List columns: Number, Order date, Promised delivery, Customer, Salesperson, Team, Untaxed, Taxes, Total, Status, Delivery status, Invoice status, Activities.
- Filters: My orders, My activities, Late, Today, Future activities, Recurring; group by salesperson, customer, order date, payment method, currency.
- **List banner**: three clickable tiles (To confirm, To deliver, To invoice) and a date-range KPI box (sales orders and sales revenue with change versus the previous period).
- Views: list, kanban, map, calendar, pivot, graph, activity.

### Quotation template
Name, type [quotation | section], validity days, recurring plan, prepayment, confirmation mail, journal, sales team; tabs: lines, description, terms, quote builder, settings.

### Price list
Name, currency, company, country groups, selectable on web, rules grid (product or category, minimum quantity, price kind [fixed | discount % | formula], validity dates), optional website access code. Print button.

### Sales team
Name, leader, email alias (inbound mail creates leads), members with monthly lead capacity, assignment domain (rules for which leads go to the team), button Assign leads.

### Subscription (a sales order with a recurring plan)
Stages: Quotation > Renewal quotation > In progress > Paused > Renewed > Churned (plus Upsell). Fields: recurring plan, start date, end date, next invoice, MRR, close reason, payment token. Buttons: Renew, Upsell, Pause, Close. Reports: MRR timeline, MRR breakdown, retention.
**Recurring plan**: name, billing period (N weeks, months or years), automatic close after N days unpaid, closable by customer [at date | end of period], optional plans for upgrade, invoice email template, pricing per product.

### Rental order
Stages: Quotation > Quotation sent > Reserved > Picked up > Returned > Cancelled. Fields: rental start, return date, product, per-hour/day/night/week price, padding time, pickup and return times. Buttons: Pickup, Return. Schedule view on a Gantt by product.

---

## CRM

### Lead and opportunity (one record, two states)
- Stages: New > Qualified > Proposition > Won; separate **Won / Lost / Pending** flag, lost reason, "rotting" (days without activity) highlighted.
- Buttons: New quotation, New rental, Won, Lost (with reason popup), Restore, Convert to opportunity, Convert to ticket, Enrich (company data).
- Stat buttons: Meetings, Quotations, Sales orders (sum), Rentals, Projects, Page views, Potential duplicates, Subscriptions.
- Fields: Opportunity name, Expected revenue, Probability (automated or manual, with a bar), Contact, Company, Email and phone (with quality warnings), Salesperson, Sales team, Expected closing, Priority (4 stars), Tags, Notes; extra info tab: address, job position, website, language, campaign, medium, source, referred by; custom properties.
- Kanban: columns per stage with the sum of expected revenue, cards show title, revenue, contact, tags, priority stars, assignee avatar, activity clock (green/orange/red by due date). Drag to move; quick-create at column top; fold/unfold; progress bar per column by activity state.
- Filters: My pipeline, Unassigned, Open opportunities, Won, Ongoing, Rotting, Lost, Overdue, Late activities, creation and closed date, group by salesperson, team, stage, country, city, lost reason, campaign, source.
- Views: kanban, list, graph, pivot, calendar (closing date), map, activity matrix, cohort.

### Lost reason, tag, activity type
Simple lookup tables (name, active). Activity type: name, icon, default summary, default user, delay after previous, category [to-do | call | email | meeting | upload | sign], chaining (suggest next activity). Activity plan: a named list of activity templates with relative due dates, launched on a record.

---

## Accounting

### Customer invoice / vendor bill / credit note / entry (one table, a `type`)
- Stages: Draft > Posted > Cancelled. Separate **payment status** [Not paid | In payment | Partially paid | Paid | Reversed].
- Buttons: Confirm (post), Send and print (email with PDF and optional e-invoice XML), Print, Register payment, Preview, Reverse entry, Credit note, Reset to draft, Cancel, Request cancel, Lock, Digitize (read a scanned bill into fields).
- Stat buttons: Payments, Reconciled entries, Journal items, Related purchase/sale orders, Assets, Deferral entries, Adjusting entries, Documents, Tax return.
- Fields: Customer or Vendor, invoice date, due date, payment terms (or explicit due date), delivery date, currency (and rate), reference, payment reference, recipient bank, journal, fiscal position, incoterm, salesperson, team, campaign; auto-post [no | at date | monthly | quarterly | yearly] until date; amount due; outstanding credits widget ("pay with this credit"); payment QR code.
- Tabs: Invoice lines, Journal items, Other info. Line columns: product, label, account, analytic, quantity, unit, price, taxes, discount, subtotal. Totals widget shows tax groups. Terms and conditions text.
- Warnings shown as banners: duplicated reference, unusual amount or date, sequence gap, partner credit limit.
- List columns: Number, Customer, Invoice date, Due date, Origin, Salesperson, Activities, Untaxed, Tax, Total, Amount due, Status, Payment status, Sent flag, Review state.
- Filters: Draft, Posted, Cancelled, Not sent, Invoices, Credit notes, To review, To pay, In payment, Overdue, Expenses to post; group by partner, journal, date, status.
- Bulk actions: post, send, print, register payment for many.
- Quick edit: a one-line encoding mode (partner, amount, tax) for bills.

### Payment
Stages: Draft > Paid (in process) > Reconciled > Canceled / Rejected. Fields: type [send | receive], customer/vendor, amount (and amount in words), date, memo, journal, payment method (manual, check, SEPA, batch, electronic token), recipient bank account, check number, transaction ID. Buttons: Confirm, Reject, Reset to draft, Refund, Print check, Void check, Mark as sent, Generate file. Stat buttons: reconciled invoices/bills, statement lines, journal entry, batch payment. Filters: customer payments, vendor payments, draft, paid, outstanding, not reconciled, checks to print, batch payments.
**Batch payment**: group payments by journal and method, produce one bank file.

### Bank statement line and reconciliation screen
Date, label, partner, amount, foreign currency amount, journal, status, running balance. The **reconciliation screen** is a split view: bank lines on the left, and for the selected line three tabs: *Match* (open invoices/bills/payments that fit, sorted by likelihood, tick several), *New* (write-off using a model: pick account, tax, label, percentage) and *Manual operations* (any journal item). Counter shows "9 to reconcile"; done lines tidy away with an "all reconciled" screen. **Reconcile models**: name, trigger [manual | automated], journals, partners, amount range, label contains/regex, payment tolerance, matching order, counterpart lines (account, tax, percentage or fixed). Filters: cash in, cash out, credit, date.

### Account
Code, name, type (receivable, payable, bank and cash, credit card, current/non-current assets and liabilities, prepayments, fixed assets, equity, income, other income, expense, cost of revenue, off-balance), default taxes, tags, currency, allow reconciliation, deprecated flag, parent account, companies, deferred account, depreciation model, current balance. Tabs: accounting, fiscal rates, consolidation. Filters by class (receivable, payable, equity, assets, liability, income, expenses).

### Journal
Name, type [sales | purchase | cash | bank | credit card | miscellaneous], short code (sequence prefix), default account, suspense account, profit and loss accounts for cash differences, currency, bank account number and BIC, bank feed mode [undefined | manual import (CSV, OFX, CAMT, PDF) | online sync], inbound and outbound payment methods, email alias to receive bills, check layout and next check number, communication type and standard (local, structured). One dashboard card per journal.

### Tax
Name, computation [percentage | fixed | percentage price-included | group of taxes], amount, type [sales | purchases | none], scope [goods | services], tax group (printed together on the invoice), included in price, exigibility [on invoice | on payment, with cash-basis transition account], country, label on invoice, distribution for invoices and refunds (which account and tax grid each part posts to), legal notes, e-invoicing category and exemption reason codes.

### Fiscal position
Name, country or country group, states, zip range, foreign tax ID, tax mapping (replace tax A with B), account mapping, legal note.

### Payment term
Name, instalment lines (percent or fixed, due after N days, end of month, day of month), early-payment discount (percent, within N days, effect on tax [on early payment | never | always]), example preview showing resulting dates and amounts, description printed on the invoice.

### Asset
Stages: Draft > Running > On hold > Closed > Cancelled. Fields: name, original value, salvage/non-depreciable value, book value, acquisition date, depreciation model (method [linear | declining | declining then linear], duration, periodicity, prorata [none | constant periods | by days]), accounts (asset, depreciation, expense), journal, linked bill. Buttons: Confirm, Compute depreciation, Pause, Resume, Modify depreciation (revalue), Sell or dispose (wizard with gain/loss entry). Tab: depreciation board with posted and future lines.

### Financial report definition
Name, availability by country or chart, lines (tree with formulas such as `sum of account ranges`, `tax grid`, `domain`), columns (period, comparison, budget), options (multi-company, comparison, journals, analytic filter, hide zero lines, drill-down to entries, export to PDF/Excel). Reports are data, not code, so a country pack can ship its own balance sheet and tax return.

### Tax return (period)
A saved period per tax report, state [draft | to approve | locked | paid], values computed from tax grids, button to post the closing entry and to lock the period.

---

## Purchase

### Request for quotation / purchase order
- Stages: RFQ > RFQ sent > To approve > Purchase order > Cancelled. Receipt status [not received | partially | fully]; billing status [nothing to bill | waiting bills | fully billed].
- Buttons: Send RFQ, Confirm order, Approve order, Send PO by email, Acknowledge (supplier), Receive products, Create bill, Print, Lock/Unlock, Set to draft, Cancel.
- Fields: Vendor, vendor reference, agreement, currency, payment terms, order deadline, expected arrival (and on-time rate for this vendor), deliver to (warehouse or drop-ship address), buyer, order date, fiscal position, incoterm, priority star.
- Tabs: Products (lines with quantity, received, billed, unit price, taxes, total), Notes, Invoices and incoming shipments, Other info.
- Filters: My orders, Starred, Waiting bills, Bills received, Late activities, warnings.

### Purchase agreement
Type [blanket order | call for tender], vendor, validity, products with agreed price and quantity; create RFQs from it.

---

## Inventory

### Product (one form, many tabs that appear as apps are installed)
- Header: name, product type [goods | service | combo], favourite star, "can be sold / purchased / expensed / rented / sold in POS" tick-boxes, image, tags.
- Tabs: General information (sales price, sales taxes, cost, purchase taxes, category, internal reference, barcode, company, internal notes), Attributes and variants, Sales (invoicing policy [ordered | delivered quantities], service tracking [none | task | project | event registration | subcontracting], optional, accessory and alternative products, descriptions, re-invoice costs), Point of sale (POS category, available in self-order), Prices, Purchase (vendors with price, minimum quantity, lead time, currency), Inventory (tracking [none | by quantity | lots | serial], routes, responsible, weight, volume, HS code, origin, delivery time, descriptions on receipts and deliveries), Accounting (income and expense account), eCommerce (website, ribbon, extra media).
- Stat buttons: On hand, Forecasted, In/Out moves, Sold, Purchased, Bill of materials, Reordering rules, Variants.
- Filters: Goods, Services, Combo, Manufactured, Components, Favourites, Published, Tracked stock, Can be sold/purchased/rented/subscribed, in POS.
- Views: kanban with image tiles (default), list, activity.

### Contact (customer, vendor, employee contact — one record)
Name, individual or company, parent company, address, phone, email, website, tax ID, job position, language, tags, industry, salesperson, bank accounts. Tabs: Contacts and addresses (child records), Sales and purchase (pricelist, payment terms, delivery method, incoterm, RFQ grouping [on order | daily | weekly], buyer, supplier currency, fiscal position, reference), Accounting (receivable and payable accounts, auto-post bills, follow-up level and next reminder, credit limit, DSO, QR payment), Notes. Stat buttons: Invoiced, Bills, Meetings, Subscriptions, Tickets, Tasks, Documents, Signatures, On-time delivery rate. Filters: customer invoices, vendor bills, overdue, employees, archived; group by salesperson, country.

### Transfer (receipt, delivery, internal, manufacturing)
- Stages: Draft > Waiting another operation > Waiting > Ready > Done > Cancelled.
- Buttons: Check availability, Validate, Print (delivery slip, labels), Return, Exchange, Cancel, Send to shipper, Print return label, Lock.
- Fields: Contact, operation type, source and destination locations, scheduled date, deadline, source document, back order of, carrier and tracking reference, weight, shipping policy, responsible, priority.
- Tabs: Operations (lines: product, demand, reserved, done, unit, lot/serial, package), Additional info, Note. A **backorder wizard** asks create / no backorder on partial validation. Detailed operations popup assigns lots, serials, packages and destination locations.
- Filters: To do, My transfers, Starred, Draft, Waiting, Ready, Receipts, Deliveries, Internal, Late, Before, Today, Tomorrow.

### Warehouse, operation type, location
Warehouse: name, short name, address, company, reception steps [1 | 2 | 3], delivery steps [1 | 2 | 3], resupply from other warehouses. Operation type: name, kind, sequence prefix, barcode, reservation method [at confirmation | manually | before scheduled date], create backorder [ask | always | never], default source/destination, return type, label printing formats. Location: name, parent, type [internal | customer | vendor | transit | inventory loss | view], storage category, removal and putaway strategies, scrap location flag.

### Reordering rule
Product, location, min, max, multiple, route [buy | manufacture | resupply], trigger [manual | automatic], vendor, "to order" quantity, forecast, deadline. List screen with a button **Order now** and **Snooze**.

### Lot / serial number, stock (quant), physical inventory
Lot: number, product, internal reference, on hand, delivery date, partner (where it went), traceability report. Quant list: product, location, lot, on hand, reserved, available, value; filters: internal locations, transit, to count, to apply, conflicts, negative stock. Counting: set counted quantity, **Apply** button posts differences; inventory date and responsible.

---

## Manufacturing

### Manufacturing order
Stages: Draft > Confirmed > In progress > To close > Done > Cancelled. Fields: product, quantity to produce, unit, BoM, lot/serial, scheduled start and end, deadline, responsible, operation type, source, project, component availability status. Buttons: Confirm, Plan, Unplan, Start, Produce all, Mark done, Cancel, Unbuild, Scrap, Reset to draft. Tabs: Components (to consume, reserved, consumed), Work orders, Miscellaneous. Stat buttons: delivery orders, scrap, source/linked orders, unbuilds, serial numbers, backorders.

### Bill of materials
Product (or variant), quantity and unit, type [manufacture | kit], reference, company. Tabs: Components (product, quantity, unit, apply on variants, manual consumption), Operations (work centre, duration mode [computed | manual], steps/instructions, quality checks, blocked-by), Miscellaneous (lead time, days to prepare, readiness policy, extra cost, notes). Overview report with cost roll-up and availability.

### Work order
Stages: Blocked > To do > In progress > Done > Cancelled. Fields: operation, work centre, MO, product, lot, quantity produced/to produce, expected and real duration, assigned employee, planned date, blocked-by. Tabs: Time tracking (start/pause logs), Components, Instructions (steps with notes and photos). Shop floor screen: tablet cards with timers and big Start/Pause/Done buttons.

### Work centre
Name, code, tag, working hours calendar, time efficiency %, capacity, OEE target, setup and cleanup time, cost per hour, employee hourly cost, expense account, alternative work centres, employees allowed, per-product capacities. Computed: OEE, load, performance, blocked time.

---

## Point of sale

- **Point of sale config**: name, journal, payment methods, pricelists, receipt header/footer, printers (receipt and preparation), floor plans, default customer, employees by access level [manager | cashier | restrictive | supervised], self-order and kiosk, presets (eat in / take away / delivery), tips, rounding, invoicing, loyalty and coupons.
- **Session**: stages Opening control > In progress > Closing control > Closed and posted. Cash counted at open and close (by coins/bills), difference posting, daily sales and refunds tabs, button Close session and post entries.
- **Order**: New > Paid > Posted (or Cancelled). Lines, payments, customer, cashier, table, guests, preset, margin, refunded order link, delivery provider status [placed | acknowledged | food ready | dispatched | completed]. Buttons: Payment, Invoice, Download receipt, Return products.
- **Payment method**: type [cash | bank | customer account | online], journal, outstanding account, integration [terminal | QR code | cash machine], currencies.
- Reports: orders, sales details (printable shift report), session report, preparation time.

---

## Projects, timesheets, planning

- **Project**: name, customer, project manager, tags, dates, allocated time, privacy [team only | invited portal users | all internal | all internal and portal], team members, billable flag and billing type, linked sales order item, recurring tasks, email alias (mail creates tasks), documents folder, ratings, milestones. Status updates [on track | at risk | off track | on hold | complete] with a written update. Stat: timesheets, tasks, milestones, purchase orders, assets, ratings. Filters: my projects, favourites, unassigned, timesheets over 100%, late milestones.
- **Task**: title, state [in progress | changes requested | approved | done | cancelled | waiting], priority, project, stage (per-project kanban columns plus a personal stage per user), milestone, assignees, project roles, tags, customer, sales order item, deadline, recurrence (every N days/weeks/months/years until), allocated and remaining time, progress, sub-tasks, blocked-by, timesheet tab with inline timer. Filters: my tasks, in conflict, unassigned, private, priority, deadline, overdue.
- **Timesheet line**: date, employee, project, task, description, hours; status draft/validated; billable; weekly grid screen with a row per task and a column per day; start/stop timer in the top bar. Approval by week.
- **Planning slot**: employee or open shift, role, project/task, start and end, allocated hours and percent, break, recurrence, note; stages Draft > Scheduled > In progress > Completed; Publish and send to employees; shift switching; conflict and leave warnings; views Gantt (by resource, role, project, sales order), map, calendar; shift templates.

---

## Helpdesk

- **Ticket**: subject, customer, team, assigned to, priority (4 stars), tags, description, stage (New > In progress > On hold > Solved > Cancelled), kanban state [in progress | ready | blocked], SLA status chip with deadline, rating, similar-tickets suggestion, links to sales order or serial. Buttons: Plan intervention, Close, Convert to task. Filters: my tickets, followed, unassigned, unanswered, open, rotting, closed.
- **Team**: name, visibility, assignment method [equal number | equal open | by tags], members, email alias, working hours, features (SLA, ratings, help centre, live chat, merge, auto-close after N days, convert to field service).
- **SLA policy**: name, team, target stage, time limit (hours or days within priority), excluded stages. Ticket shows remaining time and failed state.

---

## People

- **Employee**: name, photo, job title, department, manager, work contact, work location, working hours, company; tabs Resume (timeline), Work information, Private information (address, bank, family, education, visa, emergency contact), Payroll/contract (type, start, end, wage type, wage, pay schedule, salary structure, benefits), Settings (user, approvers for expense, time off and timesheet, PIN, badge), Skills, Certifications, Payslip adjustments. Smart buttons: contracts, documents, payslips, time off. Directory kanban cards with presence dot.
- **Time off request**: stages To approve > Second approval > Approved / Refused / Cancelled; employee, type, dates, half-day or hours, description, supporting document; filters waiting for me, my team. **Allocation**: employee/department/company, type, days, accrual plan, validity dates. **Time off type**: approval [none | by manager | by HR | both], requires allocation, unit [day | half day | hour], paid or unpaid, document required, colour. **Accrual plan**: levels with start after N days, rate per period, cap, carry-over.
- **Expense**: description, category product (unit price, per-km), quantity, total, taxes, date, employee, paid by [employee | company], account, analytic, attachment photo. Stages Draft > Submitted > Approved > Posted > In payment > Paid / Refused. Buttons: Submit, Approve, Refuse, Split, Digitize. Expenses roll up into an **expense report** per employee.
- **Payslip**: employee, structure, period, worked days and hours, inputs (overtime, bonus), lines computed by rules (code, category, amount, quantity, rate), net wage, payment date, accounting date, journal; stages Draft > Validated > Paid / Canceled; buttons Compute, Validate, Pay, Correct (creates a refund and a new draft), Send by email, Print. **Pay run** groups payslips for a period. **Structure**: ordered salary rules with a condition and a formula; rule categories (basic, allowance, deduction, gross, net); rule parameters (rates and thresholds per year); structure type holds default schedule.
- **Applicant**: name, email, phone, job, stage (New > Qualification > First interview > Second interview > Contract proposal > Contract signed), kanban state, rating stars, recruiter, interviewers, expected and proposed salary, degree, availability, source, refuse reason, skills match score; buttons Generate offer, Create employee, Refuse, Restore. **Job position**: name, department, recruiter, target, open applications, salary range, location, published on website, email alias, description.

---

## Marketing and documents

- **Mailing**: subject, recipients (model and filter or lists), body (drag-and-drop block editor with templates), send from, reply-to, A/B test (percentage, winner by opens/clicks/replies), schedule or send now; stages Draft > In queue > Sending > Sent; tracked ratios received, opened, replied, clicked, bounced; stat buttons per ratio; opt-out and blacklist.
- **Event**: name, dates, venue (address or online), organiser, tags, maximum seats, tickets (price, quota, sale window), mail schedule (before/after registration, before/after event), registration questions, badge format, stages (Draft > Booked > Announced > Ongoing > Ended), website visibility, tracks/talks. Registration desk screen to scan badges.
- **Sign template**: PDF, roles (customer, employee), field placement (signature, initials, text, date, checkbox, selection), tags, message, redirect link, validity days, authorised users. **Sign request**: signers in order, status [sent | partially signed | signed | refused | expired], audit log, completed certificate.
- **Documents**: folder tree (My drive, Company, Shared with me, Trash), card/list/preview, tags, owner, lock, link to record, share link with expiry and password, request a document from someone, rules that act on tagged files (create bill, send to sign, move).
- **Knowledge article**: title, icon, body blocks (heading, list, table, embedded view, file, template), access (workspace, shared, private), favourites, parent/children tree, published to website, trash with restore.
- **Calendar event**: subject, start/end or all day, attendees with accept/decline, location, video link, description, reminders (alarm type and lead time), privacy, recurrence (daily, weekly on days, monthly by date or weekday, until / count), linked record. Day, week, month, year views; side mini-month and attendee filter checkboxes.
- **Appointment type**: title, duration, schedule (weekly slots or fixed), who [users | resources], assignment [auto | visitor chooses], capacity, reminders, questions, confirmation and cancellation emails, minimum notice, maximum days ahead, optional payment, share link.
