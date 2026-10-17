# Gap analysis: what a complete business system has

How this was made. The feature lists come from public product documentation and public module lists of mature open-source and commercial business systems, grouped by app. Nothing here is copied code: features are rebuilt from their behaviour, never from anyone's source, and the product names are left out on purpose.

Legend: **Done** built and tested. **Partial** core is there, named gaps. **Missing** not started. Priority P1 (most businesses need it), P2, P3.

## 1. App by app

| App | Meloo | Gaps | Pri |
|---|---|---|---|
| **Accounting** | Done: ledger, invoices, bills, notes, payments, terms, taxes, multi-currency, reconciliation, assets, budgets, deferrals, statements, follow-ups | Tax groups, dimensions beyond analytic tags, cash rounding, check printing, depreciation schedules (assets exist), bank feeds, e-invoice (UBL, Peppol,), interco payments, python-expression taxes | P1 tax groups, P2 rest |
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
10. Finance depth: tax groups, dimensions, cash rounding, bank feeds, per-line deferral, e-invoicing, Bangladesh country pack.
11. Projects depth: ~~dependencies, milestones~~ done; still to do: recurring tasks, profitability; timesheet timer and approval.
12. Helpdesk depth: ~~canned responses, merge~~ done; still to do: working-hours calendar, escalation, ratings; live chat.
13. ~~Report and dashboard builder, graph view~~ boards with live tiles done; still to do: more measures, drill-down; custom objects and record types.
14. ~~Share links for documents, sign~~ done; ~~knowledge revisions~~ done, templates still to do.
15. ~~Website, blog, contact form~~ done; eCommerce on top of payments and delivery still to do.
16. Email marketing, SMS, surveys; then events, rental, maintenance, lunch, eLearning.
17. Territories, forecast rollups, field service, partner portal.
