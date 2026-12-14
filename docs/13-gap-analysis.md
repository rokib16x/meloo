# Gap analysis: what a complete business system has

How this was made. The feature lists come from public product documentation and public module lists of mature open-source and commercial business systems, grouped by app. Nothing here is copied code: features are rebuilt from their behaviour, never from anyone's source, and the product names are left out on purpose.

Legend: **Done** built and tested. **Partial** core is there, named gaps. **Missing** not started. Priority P1 (most businesses need it), P2, P3.

## 1. App by app

| App | Meloo | Gaps | Pri |
|---|---|---|---|
| **Accounting** | Complete: ledger, invoices, bills, credit notes, payments with write-offs, terms, taxes and tax groups, multi-currency, reconciliation, assets and depreciation, loans, budgets, deferrals, analytic tags and models, VAT returns with amendments, statements, follow-ups, cheque printing per bank | Left out on purpose, each with its reason under "Accounting, compared screen by screen": bank feeds, e-invoicing, payments between group companies, formula taxes | Done |
| **Payment providers** | Partial: provider interface, Stripe and SSLCommerz adapters, a test provider, pay link per invoice, online payment booked to the ledger, retry for money received but not booked | bKash and Nagad direct, PayPal, saved payment tokens, refunds, payment on sales orders and subscriptions, payment page on the shop | P1 |
| **Localisations** | Partial: Bangladesh VAT slabs, withholding (TDS), the company's BIN and address, and the VAT challan (Mushak 6.3) print | Mushak 9.1 return, a Bangladesh chart of accounts template, then India, UK, EU | P2 |
| **Sales** | Done: quotes, templates, optional lines, price lists, share link, credit, margin, targets | Kits, delivery methods and carriers, product matrix (variants grid), PDF quote builder, signed drawn signature, blanket orders, upsell (commission plans are done) | P2 |
| **Loyalty and coupons** | Partial: POS points, gift cards, coupons | Same programmes on sales orders and the shop | P2 |
| **CRM** | Done: leads, pipeline, teams, lost reasons, tags, forecast | Lead scoring and assignment rules, email-to-lead gateway, lead mining and enrich, duplicate merge, partner grading | P1 |
| **Contacts** | Done | Geolocation, address autocomplete, duplicate detection and merge | P2 |
| **Purchase** | Done: RFQ, comparison, receipts, billing | Blanket orders and calls for tender (requisition), alternatives, dropship (a supplier performance report, on time and quantity received, is done) | P2 |
| **Inventory** | Done: locations, lots, serials, counts, valuation (average), landed cost, reorder, putaway | Multi-step routes, removal rules (FIFO/FEFO/LIFO), packages and pallets, FIFO and standard costing, barcode screens (GS1), batch and wave picking, dropship, repairs, shipping carriers | P1 |
| **Manufacturing** | Partial: BOM, orders, availability, WIP | Partial production, planning board, subcontracting, OEE (work centres, routings, by-products, shop floor screen and unbuild are done) | P1 |
| **Maintenance** | Done: equipment, requests, preventive plans | Spare parts, downtime and failure reports, meter-based plans | P3 |
| **Quality** (commercial editions) | Partial: check points, checks on receipts, alerts raised by failed checks or by hand with root cause and corrective and preventive action | Checks on production and delivery, sampling, quality teams | P3 |
| **Projects** | Done: projects, tasks, sub-tasks, stages, billing from time, task dependencies, milestones, reports | Recurring tasks, project updates, burndown and profitability, task from sale line (timer and a personal To-do app done) | P2 |
| **Timesheets** | Done: lines, billing | Timer, weekly grid, approval, attendance comparison | P2 |
| **Planning** (Enterprise) | Done, with shift templates applied over a range of days | Swap requests, availability, planning by project | P3 |
| **HR** | Done: employees, departments, jobs, leaves, attendance | Work entries, contracts history, onboarding and offboarding, employee documents (skills, resume and an org chart are done) | P2 |
| **Time off** | Done, with monthly accrual plans | Carry-over limits, mandatory days, approval chains | P3 |
| **Attendance** | Done | Kiosk and badge mode, geolocation, overtime rules | P3 |
| **Expenses** | Done | Receipt OCR, per-diem, card feeds (limits per claim and per month, and when a receipt is needed, done) | P3 |
| **Payroll** (Enterprise) | Done: contracts, runs, slips, accounting | Tax slabs, loans, payslip email, bank files, end-of-service (overtime pay from attendance done) | P2 |
| **Recruitment** | Done | Job site, email gateway, talent pool (interview scorecards and offers are done) | P3 |
| **Fleet** | Done | Cost indicators, contract renewals | P3 |
| **Lunch** | Missing | Orders, suppliers, balances | P3 |
| **Helpdesk** (Enterprise) | Done: tickets, teams, SLA, saved replies, merge, reports | Email gateway, portal, live chat, knowledge links (customer ratings by emailed link, a rating report, and working hours for the promised times are done) | P1 |
| **Documents** (Enterprise) | Done: folders, versions, tags, trash, share links | Sign, spreadsheet, OCR, workspace rules | P2 |
| **Knowledge** (Enterprise) | Done, with revisions and restore | Templates, embeds, comments | P3 |
| **Sign** (Enterprise) | Partial: requests, drawn or typed signatures, certificate with file fingerprint | Templates, signing order, fields placed on pages | P3 |
| **Subscriptions** | Done, with close reasons and a churn report (revenue won and lost per month, and why customers leave) | Renewal and upsell, payment tokens | P2 |
| **Rental** (Enterprise) | Missing | Rental pricing, pickup and return, availability planner | P3 |
| **Calendar** | Partial: meetings, attendees, RSVP, busy warning, month and agenda views | Two-way Google sync of the whole calendar and Outlook (repeating meetings, mailed reminders, the Appointments booking pages and Google Calendar for bookings, with Meet links and busy times, are done) | P2 |
| **Discuss and mail** | Partial: chatter, activities, inbound mail addresses that make tickets and leads, Discuss app with public and private channels and direct messages (unread counts, refresh every few seconds) | Mail templates by model, tracking of opens, mailing lists, file sharing and reactions in chat | P1 |
| **Email marketing** | Partial: lists, plain-text campaigns, opens, unsubscribe | HTML templates and builder, A/B test, UTM and click tracking, bounces | P3 |
| **Marketing automation** (Enterprise) | Missing | Journeys with triggers and delays | P3 |
| **SMS** | Missing | Gateway and templates, marketing SMS | P2 |
| **Events** | Partial: events, public registration, ticket codes, check-in | Paid tickets, booths, tracks, badges | P3 |
| **Surveys** | Partial: questions, public link, results | Scoring, certification, branching | P3 |
| **Social marketing** | Missing | Posting and statistics | P3 |
| **Website** | Partial: pages, blog, contact form | Page builder, forum, SEO, custom domains (the contact form can make a CRM lead, a helpdesk ticket, or both) | P2 |
| **eCommerce** | Partial: published products, search, cart, checkout with cash on delivery or online payment (invoice posted, pay link), flat delivery fee, VAT, smallest order, out-of-stock rule, web orders as sales orders | Product images and variants, categories, delivery methods and carriers, coupons, wishlist, reviews, abandoned cart, customer accounts | P2 |
| **eLearning** | Missing | Courses, quizzes, certificates | P3 |
| **Live chat** | Missing | Visitor chat, operators, chatbot, rating | P2 |
| **Point of sale** | Done (large), including paying a restaurant tab in parts by item | Refund to gift card, self-order kiosk, more payment terminals | P2 |
| **Dashboards and spreadsheet** | Partial: pivot, favourites, graph view, boards you put together from live tiles (a measure from any app, read as the viewer) | More measures, drill-down from a tile, spreadsheet | P2 |
| **Data tools** | Done: import, export, automation with actions (activity, note, set field, email, webhook) | Multi-step flows, scheduled rules, data cleaning rules | P2 |
| **Auth and security** | Partial: 2FA, reset, password policy, session timeout | OAuth login (Google, Microsoft), LDAP, passkeys | P1 |
| **IoT and printers** | Missing | Scale, printers, scanners boxes | P3 |
| **Studio-style customisation** (Enterprise Studio) | Partial: custom fields | Custom views, custom models, report editor | P3 |
| **Multi-company and outlets** | Done | Inter-company rules | P3 |

## 2. Salesforce: cloud by cloud

Meloo's tenant, outlet, role and record-rule model already matches Salesforce's org, business unit, profile and sharing-rule shape; what differs is that Salesforce is metadata-driven (objects are configured), and Meloo declares them in code.

| Salesforce area | What it contains | Meloo | Gap | Pri |
|---|---|---|---|---|
| **Sales Cloud: leads, accounts, contacts, opportunities** | Lead conversion, opportunity stages, products on opportunities, teams | Done (CRM, contacts, sales) | Lead conversion into account plus contact plus opportunity in one step, account hierarchy, opportunity splits, competitor and campaign influence | P1 |
| **Forecasting** | Quota, forecast categories, rollups by manager | Partial: forecast, targets | Rollup by role hierarchy, forecast categories, adjustments | P2 |
| **Territory management** | Territories by rules | Missing | Territory model, rule-based assignment | P3 |
| **Lead and opportunity assignment, web-to-lead** | Assignment rules, queues, web forms | Partial: balanced team assignment | Queues, rule-based assignment by criteria, public lead form | P2 |
| **Einstein-style scoring** | Lead scoring, next best action | Partial: rule-based scoring | Next best action, ML scoring (later) | P3 |
| **CPQ** | Product rules, bundles, quote templates, approvals, discount schedules | Partial: quotes, templates, optional lines, approvals | Bundles and kits, product rules, volume discounts, contracted prices | P2 |
| **Revenue Cloud and billing** | Subscriptions, usage billing, invoices, revenue recognition | Partial: subscriptions, deferrals | Usage-based billing, amendments, renewals | P2 |
| **Service Cloud: cases** | Case queues, assignment, escalation rules, entitlements, milestones | Done (helpdesk, SLA) | Escalation rules, queues, entitlements, omni-channel routing (case merge is done) | P1 |
| **Knowledge** | Articles, data categories, article feedback | Done (basic) | Categories, feedback and suggestions on cases | P2 |
| **Digital engagement** (chat, messaging, voice) | Chat, WhatsApp, SMS, CTI | Missing | Live chat, WhatsApp and SMS gateways | P2 |
| **Field Service** | Work orders, scheduling, mobile, parts | Missing | Work orders from cases, dispatch board, mobile checklist, inventory van | P3 |
| **Marketing Cloud / Account Engagement** | Journeys, email, segments, landing pages, scoring | Missing | See ERP email marketing and automation | P2 |
| **Commerce Cloud** | B2B and B2C storefront, catalog, orders | Missing | See ERP eCommerce | P2 |
| **Experience Cloud (portals, communities)** | Customer and partner portals | Partial: portal | Partner portal, case portal, deal registration, self-service search | P2 |
| **Platform: objects and fields** | Custom objects, fields, relationships, record types, page layouts | Partial: custom fields | Custom objects, record types, layouts per role, formula and roll-up fields, picklist dependencies, validation rules | P1 |
| **Platform: Flow and automation** | Flow builder, triggers, approvals, scheduled flows | Partial: automation rules, approvals | Actions that update fields, create records, send mail, call webhooks; scheduled and multi-step flows, visual builder | P1 |
| **Platform: security** | Profiles, permission sets, sharing rules, field-level security, SSO, MFA, event monitoring | Done (roles, rules, field rules, 2FA, audit) | SSO (SAML, OIDC), permission-set stacking, login IP ranges, session policies, shield-style field encryption | P1 |
| **Platform: reports and dashboards** | Report builder, joined reports, dashboards, subscriptions | Partial | Report builder with chosen fields, joins, schedules and subscriptions; dashboard builder | P1 |
| **Platform: APIs** | REST, SOAP, Bulk, Streaming, Pub/Sub, Composite | Partial: REST, events feed, webhooks | Bulk jobs, composite and atomic batch, OAuth (authorization-code and client-credentials), query language (SOQL-like filter), ERP and Salesforce compatibility facades | P1 |
| **Platform: AppExchange, packaging** | Packages, sandbox, deployment | Partial: modules | Sandbox copies of a tenant, change sets, module marketplace | P3 |
| **Slack and collaboration** | Channels, record sharing, Chatter feeds | Partial: chatter | Channels, mentions, follow and notifications, feed per user | P2 |
| **Tableau CRM / Analytics** | Embedded analytics, data prep | Partial | Pivot, graph and dashboards cover most | P2 |
| **Industries** (health, financial, nonprofit, education) | Industry data models | Partial: bonton packs (retail, pharmacy, interior, cold chain, restaurant, fleet) | Nonprofit (donors, grants), education (admissions), more verticals as bundles | P3 |
| **Data Cloud, AI (Agentforce)** | Unified profile, copilots | Missing | Out of scope for core; later an MCP server over the API | P3 |

## 3. Cross-cutting gaps (matter more than any single app)

1. **Mail gateway and templates** (inbound aliases, outbound templates per model, tracking). Blocks email-to-lead, email-to-ticket, recruitment, marketing.
2. **Calendar and meetings.** Activities exist; real meetings, availability and sync do not.
3. **Online payments and a provider interface.** Blocks the shop, portal payment, subscriptions by token.
4. **Automation actions** (set field, create record, email, webhook) and a flow builder.
5. **Report and dashboard builder** and graph view.
6. **SSO and OAuth** for login and for the API.
7. **Custom objects** (the Salesforce and ERP Studio pattern).
8. **Country packs** (start with Bangladesh).

## 4. Build order from here

Each step is one tested slice, in this order. Order follows what unlocks the most.

1. ~~Automation actions (field update, email, webhook)~~ done; still to do: create-record action and mail templates by model.
2. ~~Mail gateway: inbound addresses to ticket and lead (Postmark, Mailgun and SendGrid style posts), replies added to the ticket they name~~ done; still to do: applicant, tracking of opens, outbound mail from an address.
3. ~~Calendar and meetings~~ done, with repeating meetings, reminders and bookable appointment pages.
4. ~~Payment provider interface with Stripe and one Bangladesh gateway; online invoice payment~~ done; still to do: payment tokens, refunds, more gateways.
5. ~~OAuth client credentials for the API, password policy and session timeout~~ done; still to do: SSO (OIDC, SAML), authorization-code with PKCE, atomic batch endpoint.
6. ~~CRM depth: assignment, scoring, duplicate merge~~ done; website contact form to lead done; still to do: lead conversion into account plus contact plus opportunity in one step, email-to-lead.
7. Sales depth: ~~commissions~~ done; still to do: kits, delivery methods and carriers, volume discounts.
8. Inventory depth: multi-step routes, removal rules, packages, FIFO and standard costing, barcode screens, dropship.
9. Manufacturing depth: ~~work centres, routings, by-products, unbuild, shop floor~~ done; still to do: partial production, subcontracting.
10. Finance depth: tax groups, dimensions, bank feeds, per-line deferral, e-invoicing, Bangladesh country pack.
11. Projects depth: ~~dependencies, milestones~~ done; still to do: recurring tasks, profitability; timesheet timer and approval.
12. Helpdesk depth: ~~canned responses, merge~~ done; still to do: working-hours calendar, escalation, ratings; live chat.
13. ~~Report and dashboard builder, graph view~~ boards with live tiles done; still to do: more measures, drill-down; custom objects and record types.
14. ~~Share links for documents, sign~~ done; ~~knowledge revisions~~ done, templates still to do.
15. ~~Website, blog, contact form~~ done; eCommerce on top of payments and delivery still to do.
16. Email marketing, SMS, surveys; then events, rental, maintenance, lunch, eLearning.
17. Territories, forecast rollups, field service, partner portal.

## 5. Screen-level gaps against the reference workspace (surveyed 2026-12-13)

Read-only survey of the public demo: every app's menu tree, every list, board and form screen (columns, filters, group-bys, searchable fields, stages, buttons, tabs, smart buttons) and every settings block, with how each option is stored. The raw survey is kept outside this repo (see the note at the end). This section is the gap list in our own words. Section 1 covers features; this one covers screens and behaviour.

### Done in this pass
- **Workspace palette** (`src/app/workspace.css`): neutral greys and system type for the signed-in app; buttons that carry white text in one solid accent and links, icons, selection and focus in a second. The pair is two tokens (`--ws-solid`, `--ws-action`). Light and dark. The front page keeps Meloo's indigo.
- **Smart search** (`src/app/ui/kit/search.ts`, `search-bar.tsx`): typing offers "Search *field* for: …" for each searchable field the screen declares. Values in one field are OR-ed in one chip ("Customer: burger or nadia"). Each date field can be narrowed to this/last month, quarter or year. Fields are whitelisted in the screen's `SearchSpec` and mapped to SQL in the service; the address bar carries `s=field:value` and `d=field:period`. Live on Sales and on Invoices and Bills.
- **Accounting app**: seven top-bar menus (Dashboard, Customers, Vendors, Accounting, Review, Reporting, Configuration). Invoicing screens open inside Accounting's top bar when both apps are installed (`HOSTED_IN` in `nav.ts`). The dashboard has a KPI strip and one card per journal with its work to do and twelve months of bars.

### Next, every app (shared kit work)
| Gap | What it means | Pri |
|---|---|---|
| Searchable fields on every list | Each list declares `fields` and `dates`; the service adds the SQL. Sales and invoices are done; CRM, purchase, inventory, POS orders, helpdesk, projects, HR and payroll are next | P1 |
| Group by date with a granularity | "Order date: year / quarter / month / week / day" in the group-by column | P1 |
| Custom filter and custom group | Pick any listed field and a condition | P2 |
| Row selection bar | Tick rows to swap the search for "N selected" and the bulk actions (screen buttons, Print, Actions: export, delete); sums cover the selected rows | Done on quotes and invoices; other lists to follow |
| Optional columns | A column picker at the right of the list header, remembered per person | P2 |
| Edit in the list | Lines editable in place for setup lists (taxes, payment terms, units, stages) | P2 |
| Form that saves itself | Changes save on leaving the record; a cloud icon shows unsaved changes and discards them | P2 |
| Clickable stage track | The stage track on a record moves the record when the user has the right | P1 |
| Side panel on lists | A category tree on the left (product categories, account groups, departments) | P3 |
| Activity view | Records against activity types, with due and late cells | P3 |
| Settings as blocks | Each app's settings page as titled blocks of toggles with a one-line help. Each option is stored as a company field, a system value, a user group, or "installs an app" | P2 |

### Home screens (walked in the live demo)
Every app opens on one of four kinds of home. We should give each app the right kind:
| Kind | Apps | What it has | Meloo |
|---|---|---|---|
| List with count tiles | Sales, Purchase, Rental, Expenses | Tiles that filter the list (to confirm, to deliver, to invoice; late; to submit, waiting approval, waiting payment with amounts), a period picker with a "this period against the last" box | Sales has tiles and the KPI box; purchase, expenses and rental do not |
| Board of records | CRM, To-do, Events, Projects, Employees, Recruitment, Appointments | Column counts, progress bars, quick create; rich cards (date block for events, photo for employees, wide rows with counts for job positions and appointment kinds) | CRM and projects have boards; events, employees and job positions use plain lists |
| Overview of operation cards | Accounting, Inventory, Helpdesk, Point of sale, Manufacturing | One card per journal, operation type, team, register or work centre, each with a filled button, counts that open filtered lists, and a small chart | Accounting done; inventory, helpdesk, POS and manufacturing overviews to redo in this shape |
| Special screen | Calendar, Time off, Timesheets, Planning, Documents, Knowledge, Payroll, Settings | Year calendar with balance cards (time off), weekly grid (timesheets), schedule by resource (planning), folder browser with a side panel (documents), a dated to-do checklist (payroll), titled setting blocks with a left rail of apps (settings) | Partly; see each app below |

Lists open already filtered ("my quotations", "my opportunities", "open", "current company"), and the chip can be removed. We open unfiltered.

### From the full walk of every menu screen (652 entries, 293 record types)
What the reference does on almost every screen, and where we stand. Kit work first, because one change reaches every app.

| Gap | What it means | Meloo today | Priority |
|---|---|---|---|
| Default filters on open | Each list opens with a removable chip: "my" records, open ones, a document type, or a period. The same record type gets several menu entries with different defaults (invoices / credit notes / bills / refunds; quotations / orders / to renew) | Lists open unfiltered; the kit has no default | P1 (kit: `SearchSpec.defaults`) |
| Smart search on every list | Search by field ("Customer: a or b") and date periods | Only quotes and invoices; 13 other kit lists have plain search | P1 |
| Record header | Stage bar on the right (at most about four stages, the rest folded), action buttons on the left, smart buttons with counts, tabs with the lines first, totals under the lines, chatter | Stage bar on 22 record pages; smart buttons and tabs vary by app; chatter on 16 | P1 |
| Reporting opens as a graph | Every "Reporting" entry is a graph (switch to pivot, sometimes list or cohort) of an analysis, with a period already applied (last 365 days or this year) | Report pages are tables per app; graph and pivot only on sales | P2 |
| Schedule bars (Gantt) | Planning, manufacturing work orders, rental, time-off overview, events, appointments by resource | Not built | P2 |
| Side panel | A category tree on the left of lists and boards (status, department, category, folder) | Documents only | P2 |
| Teaching empty states | Every empty list says what the thing is for and offers the first step | Mostly "Nothing matches." | P2 |
| Small tasks in a dialog | Lock dates, report date ranges, salary calculator: a short form over the current screen | Separate pages | P3 |
| "As of" accrual lists | Order lines to invoice, to bill, invoiced not delivered, billed not received, "as of" a date, grouped by partner | To-bill and to-invoice reports exist; no "as of" | P3 |
| Date-bucket boards | My tasks and to-dos grouped Inbox / Today / This week / This month / Later; the CRM forecast grouped by closing month | Boards group by stage only | P3 |
| Full-screen tools | Shop floor (tabs per work centre, operator list, work-order cards), barcode (scan or tap, Operations, Count), till (opening cash count, category chips, product cards), kitchen display (stages, average time) | We have shop floor, scan, till and kitchen screens; restyle to these layouts | P3 |

### Employees, compared field by field (2026-12-14)
Done:
- default "Working here" chip
- search by employee, manager, department, job, skill and tag
- group by department, manager, job, type, work location and start year
- presence filters and a presence dot on cards and rows (at work, on time off, not in)
- "papers expiring within 60 days" filter, for people who keep private details (HR only)
- shared birthday on cards
- work location per weekday
- personal fields: passport, visa and permit expiry, country of birth, spouse, disability
- teaching empty state
- onboarding and offboarding plans: templates under Configuration, launched from the record or on ticked rows of the list; each step becomes an activity for the employee, their manager, the launcher or a named person (the launcher, with a note, when that person has no login)
- time-off and expense approvers per employee (the manager when empty); both apps route requests to them
- count buttons on the record for payslips, contracts, expense claims and planned shifts, shown only when that app is installed and readable
- "Direct reports" button opens the directory filtered on the manager
- company-wide certifications list (certificates from resumes, end date as expiry; valid, runs out within 60 days, expired)
- headcount reports already existed (by department, job, manager, hiring year)

Still to build:
- attendance kiosk with badge or PIN check-in (with the Attendance pass; a PIN must be stored hashed and never listed)
- activity, graph and pivot views (shared kit work, for every app)
- timesheet count on the record (timesheets are kept per login, not per employee)
- a separate "end of collaboration" tab: the departure date, reason and note show in the record header today
- custom properties

### Expenses, compared screen by screen (2026-12-14)
Done:
- "My expenses" opens on My expenses + Action required, with the amounts at each step on top (to submit, waiting approval, waiting reimbursement), each a link to its filter
- smart search: My expenses, My team, Waiting for my decision, Action required, paid by the company or the employee, each status, each kind; search by expense, employee, department, kind; group by employee, kind, status, paid by, month, department; total at the foot
- Submit, Approve and Pay back on ticked rows
- the record follows the shared layout: status bar (Draft, Submitted, Approved, Paid; company-paid skips Approved), Submit, Approve, Refuse with a reason, Pay back from a bank or cash journal, Reset to draft (while waiting or refused), Split, receipts and the chatter
- paid by the company: approving settles it, booked against the bank, nothing to pay back
- kinds of expense with a fixed price per unit (mileage: quantity x price, worked out in SQL), a reference code and a guideline shown on the claim
- split a draft into parts that must add up exactly; each part carries the receipt (shared file bytes are kept while any part uses them)
- Expenses analysis: amounts by kind, employee, department, month or payer, split by step, for a date range
- notes on a claim

Still to build:
- graph and pivot views (shared kit gap, see the list below)
- separate Posted and In payment states (today approval posts at once)
- per-kind expense account and purchase taxes (belongs in the accounting glue's own table)
- re-invoicing a cost to a customer's sales order
- reimbursing through the payslip
- receipts by email and receipt reading (OCR)
- limits per job position with "cap to policy"

Attendance: the reference demo has no Attendance app installed, so it could not be studied there; Meloo keeps its own attendance screens for now.

Found while checking: colleagues could see the kind of someone's leave (for example sick leave) in the directory and the time-off overview. Now they see only that the person is off; the kind shows to HR, the approver and the person.

### Time Off, compared screen by screen (2026-12-14)
Done:
- "My time off" opens on balance cards, a twelve-month calendar (approved days filled in the kind's colour, waiting days striped, refused outlined, weekends shaded, holidays and mandatory days marked) and a side column with the legend, mandatory days and public holidays; year switch and "New request" dialog
- Requests list with smart search: Waiting for me (default for approvers), My time off, My team, My department, Missing document, each status, each kind; search by employee and kind; group by employee, kind, status and start month; Approve on the row and on ticked rows
- a record page per request: Approve / Validate / Refuse with a reason / Cancel, a status bar, the approval route, a supporting document and the chatter
- Allocations list with validity status, and the Overview month grid of who is off (everyone's approved time off, requests only where readable)
- kinds of leave: who approves (nobody, the time-off approver, HR, or the approver then HR as a second step), supporting document expected, balance below zero up to a limit, count calendar days, a colour
- half days say morning or afternoon
- mandatory days, for everyone or a department and the departments under it; employees can't ask for time off on them, HR still can
- every form in the app now keeps what was typed when the server refuses it (it is cleared only after a success)

Still to build:
- hours as a unit (time off by the hour)
- group time off (one request for a whole department or company)
- employees asking for allocations themselves, with their own approval route
- a balance report as of a date

### Accounting, compared screen by screen (2026-12-14, first pass)

Already on par: the dashboard (KPI tiles and one card per journal with its counts and monthly bars), journal entries, journal items, reconciliation with rules, recurring entries, deferrals, budgets, currencies and revaluation, year-end closing and lock date, follow-ups, customer statements, batch payment runs, payment terms with instalments and early-payment discount, fiscal positions, withholding, the main statements (balance sheet, P&L, cash flow, trial balance, general and partner ledger, aged balances, VAT). Assets are their own app.

Built in this pass (invoices and bills):
- **List**: payment-status filters that combine with OR (To pay, Partially paid, Paid, Overdue) and Not sent; group by payment status, customer or supplier, invoice month or due month, each group with its own sums; a totals line for everything the search finds (not only the page), in the company currency with credit notes counted as negative, added up in the database; a Graph view of the same groups; a Sent mark on each row; Send by email in bulk.
- **Record**: smart buttons for payments, credit notes, the invoice a credit note corrects, and the journal entry; a Journal items section with the entry's lines; **Send** (to the customer's address or one typed, with an optional message, the lines, total, what is still owed and a portal link for customers who have one; every send is kept, so the page shows when it was last sent); **Credit note** (a reason and a date make a draft with the same lines and tax rates; change it to credit part, then post to reduce what is owed).
- Fixed: saving an edited credit-note draft lost the invoice it corrects; a posted credit note still counted as owed (what it settles on the invoice it corrects was not counted against it) in the list, on the dashboard cards, in aged balances, statements and the customer portal. One rule now applies everywhere, including the open-instalments view (billing migration 0013).

Built in the second pass:
- **Payments**: separate lists for customer and vendor payments, with filters (posted, cancelled, open or fully applied), group by partner, journal, month or direction, search by number, partner or reference, a date range and totals for the whole search. Each payment has its own page: what it was applied to (with Un-apply), the journal entry and its items, tax held back, what is not yet applied, and Cancel.
- **Audit trail** (Review > Control, accounting managers only): who posted, cancelled, changed or set up what and when, across invoices, payments, entries and accounting setup, with filters by kind and action, search by document or person, and a date range.
- **Aged receivable and aged payable** as two reports: an As of date, each partner linking to their open documents, and a totals row.
- **Journals** (Configuration > Journals): the list with kind filters, and per journal its name, a bank account number, and for bank and cash journals an account of their own, so a company can run two banks or petty cash per branch. Payments, expenses, payroll, landed costs, fleet costs and assets post through the journal's own account when it has one (tested for payments; the others use the same lookup), and the dashboard card shows that account's balance. The journals the system books to by code (SAL, PUR, BNK, CSH, GEN, POS, STK) can be renamed but not archived; an archived journal leaves every picker.

Built in the third pass:
- **Credits and refunds**: a credit note can be larger than what its invoice still owes (a paid invoice can be credited too). It settles what is owed and keeps the rest as credit for the customer (or from the supplier), shown on the credit note, as "credit left", and in aged balances. The credit can be used on another open invoice of the same partner (also picked up by "Use credits"), or paid back as a refund: a payment out to the customer that books against the receivable and files under customer payments with a Refund mark, netting their totals. A refund is cancelled rather than un-applied; a credit note that has been paid back can't be cancelled; the credit notes of one invoice can't add up to more than the invoice. Credit left has its own state ("Credit left") and is never counted as unpaid or overdue, on the list or the dashboard; refunds appear on customer statements. The database checks every use of a credit note against what it carries (billing migration 0014).
- **Invoice analysis and bill analysis** (Reporting > Management): invoice lines as a pivot by two of customer or supplier, product, account, month and type, measured in untaxed amount, total with tax or quantity, with row and column totals; posted documents by default, credit notes counted as negative.
- **Journal audit** (Review > Control, accounting managers): each journal's numbering per series with gaps (a failed posting gives its number back, so a gap means a posted entry is gone; the series is also compared with its number counter, so entries removed from the end show), entries dated out of order and drafts waiting.
- **Secured entries**: every posted entry gets a SHA-256 fingerprint of its number, date, journal and lines, chained to the previous entry of its journal, written by the database at commit under one lock per company, so commits posting to several journals can't deadlock (accounting migrations 0010 and 0011; existing entries were chained on upgrade). The journal audit recomputes the chain and names any entry changed, rewritten or removed outside the application.

Built in the fourth pass:
- **VAT returns** (Accounting > Closing, accounting managers): the next period's figures read from the VAT accounts in the ledger, company-wide, so VAT booked by the point of sale or by hand counts too, split by where it came from and by what earlier periods left. Filing posts one entry on the period's last day that empties VAT charged and VAT paid into a VAT settlement account (2120, a new setting), which then shows what to pay or reclaim; paying it is an ordinary bank entry. Periods follow each other without overlap, a filed return can't be changed (the app role can't update or delete it), and the books can be closed up to the period end in the same step (accounting migrations 0012 and 0013).
- **Analytic report** (Reporting > Management): tagged ledger lines of one tag category as a pivot by two of tag, account, month, partner and journal, income positive and costs negative, income and expense accounts or all.
- **Salesperson on customer invoices**: the person who made the sales order, or who wrote the invoice, changeable on the draft; carried to credit notes; a search field and a group on the invoice list.
- **Accounting date**: an invoice or bill can be booked on a later date than its own (a bill that arrives after its month was reported). The ledger entry, the VAT report, the VAT card and currency revaluation follow it; statements, due dates and overdue follow the invoice date (billing migration 0015).
- **Reconciled payments**: a payment shows Reconciled once its bank line is matched to the statement (alone or in a bundled deposit), on the list (with a filter) and in its status bar.
- **Sales and purchase journals' own accounts**: SAL can name an income account and PUR an expense account for invoice lines that name none.
- Currency revaluation now covers credit left on foreign credit notes and adds up in the database; batch payment totals likewise. Pivot figures show thousands separators.

Built in the fifth pass:
- **Draft payments**: a payment can be saved as a draft (same form, "Save as draft"). It gets no number and books nothing until it is posted from the payments list, one at a time or all together; posting applies it to invoices as asked. Removing a draft leaves no gap in the numbering (billing migration 0016).
- **Payment methods**: bank transfer, cheque, cash, card or online on each payment, with the cheque number for cheques.
- **Mark as sent**: money going out can be marked sent (and unmarked) once posted, with a Sent filter and badge on the list and a Sent step in the status bar; the mark is kept beside the payment, so the posted payment itself stays frozen.
- **Cash rounding** (Billing settings): customer invoice totals in the company currency round to a step such as 1 or 0.50. The difference shows on the invoice as its own line and is booked to the cash difference account; credit notes mirror it; bills and foreign-currency documents stay exact (billing migration 0017).
- **Splitting a line across tags** (journal entries): in the journal entry editor a line's tag can be split across several tags of the same category with percentages that must add up to 100 (checked when saving and again by the database when the transaction commits). The profit-by-tag and analytic reports, the per-tag profit and loss, and the vehicle and interior project reports weight the line by its share (accounting migration 0014).

Built in the sixth pass:
- **Distribution models** (Configuration > Analytic accounting, accounting managers): a model shares every income or expense line booked to an account, for a customer or supplier, or both, across tags of one category. The most specific model wins (account and partner, then account, then partner). It fills only lines with no tag of their own in that category, everywhere lines are written: journal entries, invoices and bills, the point of sale, payroll, expenses, stock. Turning a model off leaves lines already written as they are (accounting migration 0015).
- **Invoices and bills split across tags**: the document-wide tag can be turned into a split with percentages. At posting the split applies to each income or expense line that doesn't carry its own tag in that category. Credit notes copy it, and a posted document lists its tags and shares (billing migration 0018).
- **Cheque printing**: a posted payment going out by cheque prints at cheque size (203 x 89 mm) with the payee, the date, the amount in figures and in words counted in lakh and crore ("Twelve Lakh ... Taka and Fifty Paisa Only"), an A/C Payee crossing and the company's signature line.
- Distribution models skip the year-end closing entry (so a tag's year isn't cancelled) and match a partner only when every line of the entry that names one names the same partner. A model with a tag that has been switched off is skipped.
- **Delivery address and incoterms** on invoices and bills (Incoterms 2020 with a named place), shown on the document and in the customer portal and carried to credit notes (billing migration 0019).

Built in the seventh pass:
- **Payment differences**: paying one invoice or bill for less than it owes can mark it fully paid, writing the rest off to an account chosen on the payment form (bank charges, a small discount, what a supplier let go). The write-off is its own settlement with its own entry, shown among the invoice's payments, and un-applying it reverses the entry (billing migration 0020).
- **Tags on each invoice line**: every line of an invoice or bill can be tagged, or shared across tags, per category, from the lines table. Per category the first that applies wins: the line's split, the line's tag, the document's split, the document's tag, a product model, then the ledger's account and partner models. Credit notes copy the line splits.
- **Distribution models by product** (Configuration > Distribution models, "By product"): every invoice or bill line for the product is tagged by the model when nothing else tags it (billing migration 0021).
- **Cash rounding rules**: round to the nearest step, always up or always down; each customer invoice can keep its exact total. The VAT challan shows the rounding and the amount payable (billing migration 0022).
- **Amended VAT returns**: VAT booked into the period of the latest filed return after it was filed shows as "Changes after filing"; filing the amendment books it into the settlement account, dated the period end, as a return of its own marked Amendment (accounting migration 0016).
- **Contact addresses**: a contact keeps delivery, invoice and other addresses (archived, never deleted); a customer invoice picks a saved delivery address or takes typed text (contacts migration 0003).

Built in the seventh pass, second part:
- **Loans** (Accounting > Management > Loans): amount, yearly rate, months, first due date, lender, loan and interest accounts and the bank or cash journal. The draft shows its equal-instalment schedule (worked out in SQL; the last line clears the balance); confirming fixes it and can book the money received; each instalment books principal to the loan account and interest to its expense account, one at a time or all due up to a date, and the loan closes when paid off. The list doubles as the loans analysis, with totals added up in the database (accounting migration 0017).
- **Account tags**: tags on accounts, a filter on the chart of accounts and on the trial balance.
- **Fiscal year end**: a day and month in the settings (30 June in Bangladesh); the profit and loss, cash flow and analytic reports open on the current fiscal year.
- **Review marks**: a posted entry can be marked reviewed (who, when) or have the mark taken off; journal items can be narrowed to "To review".
- **Analytic items**: every tagged ledger line, one row per tag with its share and amount, filtered by category, tag and dates.
- **Cheque layouts per bank journal**: where the date, payee, amount in words and in figures go, in millimetres, and whether to print the crossing; the cheque prints at those positions or falls back to the standard cheque.
- **Draft payments waiting**: an invoice or bill shows the draft payments that name it, or that will pay the partner's oldest documents first.
- **VAT per rate** in the invoice totals when a document carries more than one rate. **Incoterms** as a reference list. The menu gains Loans, Analytic items, To review, Assets, Depreciation schedule, Customer statement, Batch payments, Products, Inventory valuation, Unrealised currencies, Deferred revenues and expenses, Account tags, Fiscal year, Cash rounding and Incoterms.

**Accounting is complete.** Everything left from the reference is left out on purpose:
- Reset to draft: a posted document is cancelled and reversed, so the ledger stays append-only.
- Bank feeds (online synchronisation) and vendor bill digitising: both need an outside service; statements are imported from files.
- Tax units, horizontal report groups, a custom report builder, annual report working files and several ledgers per company: built for groups of companies and auditors abroad, not for the businesses this is for.
- Tax grids per return box: lines keep the VAT rate, not a tax record, and the VAT return is built from the Mushak 9.1 boxes instead.
- A suspense account per bank journal and payment methods with their own outstanding accounts: statement lines are not booked on import and payments book straight to the bank or cash account, and reconciliation matches ledger lines.
- Sales teams on invoices: teams live in CRM; invoices carry the salesperson.
- Refunds in a currency other than the credit note's.
- The VAT closing entry is booked at the head office, so VAT clears company-wide, not per outlet.
- A choice of printable invoice templates: there is one invoice print, with the company's logo, VAT numbers and the Mushak 6.3 challan beside it.
- Analytic plans with accounts of their own and distribution models per company: analytic tags live in categories on the main ledger, and each company is its own workspace.
- Cash rounding per journal: rounding is set per company, with a per-invoice choice to keep the exact total.
- Tax return working files: the return is built from the ledger's VAT accounts, and the VAT report and journal items give the detail behind it.
- E-invoicing (UBL, Peppol): not used by tax authorities here; invoices print and go out as PDF.
- Payments between companies of one group: each company is its own workspace.
- Taxes worked out by formulas written as code: taxes are a rate, a group of rates, or a compound group, so nobody can run code through a tax.
- Fiscal positions and payment terms are sections of the invoicing settings rather than menus of their own.

### Appointments, compared screen by screen (2026-12-14)

Built in this pass:
- **Opening screen** is a board of appointment kinds, one wide card each: staff, length, how many bookings wait to be confirmed and how many are coming up (both open the filtered bookings), Published or not, Preview and Share (copies the booking address), Configure and Publish / Unpublish. Search by name or staff; My appointments; Published / Not published. New asks only name, address, person and length, then opens the kind's page with weekdays 9 to 5 filled in.
- **A kind's page** follows the reference's tabs as sections: the booking address with Copy link; Availability (several staff, assigned automatically to the free person with the fewest bookings that day or chosen by the visitor, weekly hours, buffer, earliest and furthest booking, time zone); Options (confirm automatically or by hand, cancel online until N hours before, Google Meet link); Messages (introduction on the booking page, confirmation shown and emailed once booked); Questions.
- **Questions** asked on the booking form: single line, multi-line, phone, dropdown, radio, checkboxes; required or not. Answers are checked on the server and kept with the booking as asked, so later changes to a question never rewrite old answers.
- **Bookings** keep the person they are with. A slot stays open while anyone on the kind is free, and one person can't be booked twice at the same moment (database index per person). Pending bookings hold the time.
- **Bookings list** (Schedule menu): upcoming by default, To confirm, Confirmed, Cancelled, My bookings; search by customer, appointment, staff; group by appointment, staff, status, day; times on the kind's clock; answers under the customer; Confirm and Decline / Cancel per row and in bulk.
- **Visitor side:** introduction, "Anyone" or a named person, a request page while waiting for confirmation, the confirmation message and video link once confirmed, and the cancel link stops working inside the cancellation window (the server refuses too, not only the page).
- **Reporting > Answers** (group by question, answer or appointment) and **Configuration > Closing days** (company-wide days with no bookings).

Built in the second pass (closes the app):
- **Resources** (Configuration > Resources): tables, courts or rooms with a capacity, archived rather than deleted once used. A kind can be booked on resources instead of a person: each booking gets the smallest free resource with room for the party. With "Manage capacity" several bookings share a resource until it is full, and past a set percentage new bookings wait for confirmation. Without it, one booking takes the whole resource.
- **Schedules:** weekly hours can be limited to a date range, or a kind can offer only a list of times ("custom slots"); the public page then shows only the days that have one.
- **Shared links** (Schedule > Shared links, My links by default): Share on a kind makes a link with one person preselected, even on kinds that assign automatically, and counts the bookings that came through it. A one-off link offers a few chosen times to one customer: it is a copy of the kind kept off the booking pages, each time disappears once booked, and deleting the link switches it off.
- **Guests:** the customer may add up to the kind's limit (0 to 10) of email addresses; each guest gets the booking, the reminder and any confirmation.
- **Reminders** by email a set number of hours before (each booking is reminded once, and not when it was made inside the window). **Ratings:** once the appointment is over the customer gets a private link to give one to five stars and a comment (valid 30 days); Reporting > Ratings shows the average and spread per kind, and each rating sits on the booking. Both run as a scheduled job every five minutes.
- **CRM lead from a booking** (a kind setting): the Appointments + CRM link module makes a lead owned by the person the booking is with, with the answers in its description. It installs itself when both apps are present.
- **Back office:** Book for a customer (Schedule menu, New on the bookings list, and on each kind) offers any free time inside the hours without the visitor's notice and booking-window limits; managers book anyone, members only with themselves. The week board (Schedule > Week board) shows bookings per person or per resource, with closing days shaded. Reporting > Bookings analysis counts bookings by kind, person, resource, month, weekday or status, with confirmed, waiting, cancelled and the people coming.
- **Visitor side:** /book/<company> lists every published kind; parties choose their size first on resource kinds; the confirmation page names the table and the party.

Left out on purpose:
- SMS reminders: the platform has no SMS channel. Reminders go by email.
- Payment at booking: online payments do not yet report back when a payment is settled, so a paid booking could not be confirmed reliably. Bookings that need a deposit use "confirm by hand" and an invoice.
- Embedding the booking page inside another website: framing is refused for every page (it guards against click-jacking). Websites link to /book/<company> instead.
- A month calendar of bookings: they already appear on each person's calendar as meetings, and the week board covers the per-resource view.

### Planning, compared screen by screen (2026-12-14)

Built in this pass:
- **Schedule as a timeline** (the opening screen): Day (24 hours, shifts placed by time), Week and Month scales with earlier / later / today; one row per person with open shifts on top, or one row per role (group by role). Planners see every active person, so empty rows show who is free, with planned hours and a bar against what they can work (daily hours on working days, less approved time off; red when over).
- **Shifts** are coloured by their role (roles get a colour in setup), drafts are striped, a red mark flags a shift that needs attention (approved time off, or another shift at the same time), and ↻ marks a repeat. A shift opens a card with Edit, Delete, Delete this and later repeats, Take it (staff, open shifts) and Give it back.
- **New shift** dialog: who, role, start, end, note, "may give it back", and Repeat every N days or weeks until a day (as one series; repeats that clash are skipped; the first must be possible). Publish publishes the period shown; the menu has Copy previous week and Add shifts from a template.
- **Giving a shift back:** when the planner allowed it, the person on a published shift can release it before it starts; it becomes an open shift.
- **Smart search:** Open shifts, My shifts, Draft, Published, Needs attention; employee and role; a list view with group by employee or role. Menus as in the reference (Schedule by person / by role / open shifts, My shifts, All shifts, Configuration).
- Form times are now read as UTC, matching how the schedule shows them (before, a server outside UTC would shift an edited time).

Still missing against the reference:
- Times are UTC throughout; "today" is the UTC day. Company and personal time zones are a platform-wide gap.
- Drag and drop on the timeline, resizing, and the "to schedule" side panel; Auto plan; printing the schedule.
- Shifts linked to projects, tasks, customers or sales orders; materials (non-human resources); allocated percentage; shift states beyond draft / published (in progress, completed, signed report); maps.
- Planning analysis reports.

### Payroll, compared screen by screen (2026-12-14)

Built in this pass:
- **Payslip adjustments** (Employees > Payslip adjustments): an addition or deduction for one person, once or every month from a start month, optionally up to a total (a loan repaid in instalments). Pay runs take running ones when worked out; the last instalment is only what is left of the total. Paid so far counts confirmed and paid payslips only, so a draft run never counts itself. Confirming a run finishes one-off adjustments and those that reached their total. Once a confirmed payslip has used one, only its name, note and total can change; raising the total starts it again. Search: Running (default) / Done, One-off / Every month, Additions / Deductions; by employee and name.
- **Payslip list:** smart search (Draft / Confirmed / Paid; employee, department, month), group by month, employee, department or status, and gross / deductions / net totals per group and in the footer, added up in the database. Columns now include pay run, department and worked days.
- **Payslip page:** status bar, stat buttons (the person's payslips, their running adjustments), name and period, net pay and worked days of the month's working days, chips for work, unpaid leave and overtime, and the computation table with quantity, rate, base and total (gross row, then deductions, then net). Lines remember how they were worked out.

Still missing against the reference:
- Per-slip actions (validate, pay, correct, credit notes, off-cycle payslips): we confirm and pay by run.
- Salary structures and rules (rule categories, parameters, input sections), benefits, premium pay, and the salary calculator / package configurator.
- Working schedules per person and hours on the payslip; payslip email; warnings ("has issues"); payroll dashboard; working-days and other-inputs reports.

### Recruitment, compared screen by screen (2026-12-14)

Built in this pass:
- **Opening screen is now the job positions board.** One wide card per position: star (each person's own favourites, listed first), department and recruiter, tags, "Advertised", and three counts that open the applications: new, in progress, still to recruit (target minus hired). Search by position and department; filters My favourites, My job positions, Advertised, Open/Closed (Open by default). New, Edit, Close/Reopen and Delete sit on the board.
- **Position form:** recruiter, target, lowest/highest salary (range checked), tags, "Advertised" flag, description. Configuration > Job positions keeps the list view with the same form.
- **Applications** (`/recruitment/applications`): board by stage (drag, or the arrows) and a list with group by job, stage, recruiter, refuse reason or month. Smart search: My applications, Unassigned, In progress/Hired/Refused, Ready/Waiting/Blocked, Directly available, one filter per refuse reason; field search on applicant, email, job, department, recruiter, stage and tag. Cards show tags, evaluation stars, recruiter, days in the stage and the state dot (click to set In progress, Ready for next stage, Waiting, Blocked; moving to a new stage resets it). Ticked rows can be refused with a reason from the selection bar's new Actions menu.
- **Applicant form:** LinkedIn, recruiter (defaults to the position's), tags, and a Details part with degree, available from, expected and proposed salary, source. The record has the clickable stage bar, the state dot by the name, days in the stage, stat buttons (Employee, Applications from the same email, Interviews), and Refuse as a popover with a reason and a note. A refused applicant's bar reads "Refused".
- **Refuse reasons** (Configuration): six seeded per company, managers can add, rename, reorder and switch them off; a reason in use can't be deleted.

Still missing against the reference:
- Talent pools, skills matching and the matching score; interviewers per position; email alias per position.
- Refuse emails (each reason linked to a template) and the reference's offer refusal reasons.
- Source/medium/campaign tracking and the five recruitment reports (we have the dashboard counts and the interview summary only).
- "Advertised" has no public effect yet: there is no careers page listing positions. When the website gets one, it should read this flag.
- Department side panel on the board; group-by on the positions board.

### App by app
| App | Screens the reference has that we lack, or have in another shape | Pri |
|---|---|---|
| **Accounting** | None left: every screen is built or left out on purpose, with the reason, under "Accounting, compared screen by screen" | Done |
| **Sales** | Product attributes and pricelists under Products, delivery methods and online payment setup, headers and footers for quotes | P2 |
| **CRM** | My activities, my quotations, lead mining requests, activity types and plans as setup lists, activities report | P2 |
| **Purchase** | Purchase agreements (blanket orders, calls for tender), product categories and units of measure under Configuration | P2 |
| **Inventory** | Warehouses and operation types as setup lists, scrap, returns report, moves analysis, delivery methods, label printers | P1 |
| **Manufacturing** | Unbuild orders, scrap, work-order planning board and kanban, employee planning, OEE report, production analysis, operations list | P2 |
| **Point of sale** | Payment methods, presets (dine in, takeaway, delivery), printers, coins and notes for counting, floor plans, note models, preparation stages, combo choices, product tags and courses as setup lists, preparation-time report | P1 payment methods, P2 rest |
| **Project** | My tasks, project templates and roles, customer ratings, margins and forecast margins reports | P2 |
| **Timesheets** | My timesheets, a weekly assistant, "to validate" lists for the last period, reports by billing type | P2 |
| **Planning** | Schedule by role, by project and by sales order; map views; materials | P3 |
| **Helpdesk** | SLA policies and SLA status report, canned responses, my tickets | P1 SLA |
| **Employees** | Learning (certifications, courses), onboarding and offboarding plans, headcount and skills inventory reports, working schedules | P2 |
| **Recruitment** | Talent pools, offers, hiring velocity and team performance reports, degrees, offer refusal reasons, job board emails | P2 |
| **Time off** | My days off, allocations, balance report, mandatory days, automatic rules | P2 |
| **Payroll** | Salary calculator, benefits and premium pay, salary structures and rules as setup lists | P2 |
| **Expenses** | Expenses to process, expense products as setup | P3 |
| **Email marketing** | Mailing contacts, dynamic lists, templates, opt-out report and reasons, blocked addresses, link tracker | P2 |
| **Events** | Registration desk, attendees and revenue reports, event templates, stages, questions | P2 |
| **Website / shop** | Menu editor, redirects, ribbons, page views and visitors reports, SEO per page | P3 |
| **Contacts** | Industries, countries, states and country groups as setup lists | P3 |
| **Discuss** | Call history, canned responses, channel roles | P3 |
| **Appointments** | Done: resources with capacity, custom and date-limited schedules, shared and one-off links, guests, reminders, ratings, CRM leads, booking for a customer, week board, bookings analysis. Left out with reasons under "Appointments, compared screen by screen": SMS, payment at booking, embedding | Done |
| **Knowledge, Documents, Sign, Dashboards** | Spreadsheet templates, sign fields and tags, dashboard sections and share links | P3 |

### Not copied, on purpose
The product's name, logo, app-icon artwork, illustrations, and its CSS or code. Our screens are rebuilt from measured behaviour and proportions only.

The raw survey (menu tree, per-screen data, settings blocks, and the script that made them) lives outside the repo in a sibling folder named `meloo-design-reference`. Rerun its `survey.py` to refresh it.
