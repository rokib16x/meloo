# Gap analysis: the open-source ERP and Salesforce

How this was made. ERP: I read the module manifests of the public ERP repository (`the public source repository`, master at ff7f6c6, 641 addon folders: 412 functional apps and 229 country localisations `l10n_*`) and grouped them by app. Salesforce: from its public product documentation, grouped by cloud. Nothing here is copied code. the open-source ERP is LGPL-3 (reading it for ideas is fine; copying code brings licence duties), the commercial ERP and all of Salesforce are proprietary, so we rebuild behaviour from the feature list, never from their source.

Legend: **Done** built and tested. **Partial** core is there, named gaps. **Missing** not started. Priority P1 (most businesses need it), P2, P3.

## 1. ERP: app by app

| ERP app (addons) | Meloo | Gaps | Pri |
|---|---|---|---|
| **Accounting** (`account`, `analytic`, `account_payment`, `account_debit_note`, `account_check_printing`, `account_tax_python`) | Done: ledger, invoices, bills, notes, payments, terms, taxes, multi-currency, reconciliation, assets, budgets, deferrals, statements, follow-ups | Tax groups, dimensions beyond analytic tags, cash rounding, check printing, depreciation schedules (assets exist), bank feeds, e-invoice (UBL, Peppol, `account_edi*`), interco payments, python-expression taxes | P1 tax groups, P2 rest |
| **Payment providers** (22 `payment_*`) | Missing | A provider interface plus Stripe, PayPal, SSLCommerz/bKash for Bangladesh, online invoice payment, payment tokens | P1 |
| **Localisations** (229 `l10n_*`) | Missing | Country packs: chart of accounts, taxes, reports. Start with Bangladesh (VAT, TDS), then India, UK, EU | P2 |
| **Sales** (`sale`, `sale_management`, `sale_margin`, `sale_pdf_quote_builder`, `sales_team`, `product_matrix`, `sale_expense`, `sale_timesheet`) | Done: quotes, templates, optional lines, price lists, share link, credit, margin, targets | Kits (`sale_mrp`), delivery methods and carriers (`delivery`, `stock_delivery`), product matrix (variants grid), PDF quote builder, signed drawn signature, blanket orders, upsell (commission plans are done) | P2 |
| **Loyalty and coupons** (`loyalty`, `sale_loyalty`, `pos_loyalty`) | Partial: POS points, gift cards, coupons | Same programmes on sales orders and the shop | P2 |
| **CRM** (`crm`, `crm_iap_*`, `crm_mail_plugin`, `crm_livechat`, `partnership`) | Done: leads, pipeline, teams, lost reasons, tags, forecast | Lead scoring and assignment rules, email-to-lead gateway, lead mining and enrich, duplicate merge, partner grading | P1 |
| **Contacts** (`contacts`, `base_geolocalize`, `partner_autocomplete`) | Done | Geolocation, address autocomplete, duplicate detection and merge | P2 |
| **Purchase** (`purchase`, `purchase_requisition`, `purchase_alternative`, `purchase_stock`, `purchase_mrp`) | Done: RFQ, comparison, receipts, billing | Blanket orders and calls for tender (requisition), alternatives, vendor rating, dropship (`stock_dropshipping`) | P2 |
| **Inventory** (`stock`, `stock_account`, `stock_landed_costs`, `barcodes`, `product_expiry`, `stock_delivery`, `repair`) | Done: locations, lots, serials, counts, valuation (average), landed cost, reorder, putaway | Multi-step routes, removal rules (FIFO/FEFO/LIFO), packages and pallets, FIFO and standard costing, barcode screens (GS1), batch and wave picking, dropship, repairs, shipping carriers | P1 |
| **Manufacturing** (`mrp`, `mrp_account`, `mrp_subcontracting`, `mrp_repair`) | Partial: BOM, orders, availability, WIP | Work centres, routings and operations, by-products, partial production, unbuild, planning board, shop-floor screen, subcontracting, OEE | P1 |
| **Maintenance** (`maintenance`, `stock_maintenance`, `hr_maintenance`) | Done: equipment, requests, preventive plans | Spare parts, downtime and failure reports, meter-based plans | P3 |
| **Quality** (Enterprise in ERP) | Partial | Checks on production and delivery, sampling, quality alerts and teams | P3 |
| **Projects** (`project`, `project_todo`, `project_account`, `project_purchase`, `project_stock`, `sale_project`) | Done: projects, tasks, sub-tasks, stages, billing from time, task dependencies, milestones, reports | Recurring tasks, project updates, burndown and profitability, to-do app, task from sale line (`sale_project`) | P2 |
| **Timesheets** (`hr_timesheet`, `hr_timesheet_attendance`, `project_timesheet_holidays`) | Done: lines, billing | Timer, weekly grid, approval, attendance comparison | P2 |
| **Planning** (Enterprise) | Done | Templates, swap requests, availability, planning by project | P3 |
| **HR** (`hr`, `hr_skills`, `hr_work_entry`, `hr_calendar`, `hr_presence`) | Done: employees, departments, jobs, leaves, attendance | Skills and resume, org chart, work entries, contracts history, onboarding and offboarding, employee documents | P2 |
| **Time off** (`hr_holidays`) | Done, with monthly accrual plans | Carry-over limits, mandatory days, approval chains | P3 |
| **Attendance** (`hr_attendance`) | Done | Kiosk and badge mode, geolocation, overtime rules | P3 |
| **Expenses** (`hr_expense`) | Done | Receipt OCR, per-diem, policy limits, card feeds | P3 |
| **Payroll** (Enterprise) | Done: contracts, runs, slips, accounting | Tax slabs, overtime and attendance pay, loans, payslip email, bank files, end-of-service | P2 |
| **Recruitment** (`hr_recruitment`, `hr_recruitment_survey`, `website_hr_recruitment`) | Done | Job site, email gateway, scorecards, offers, talent pool | P3 |
| **Fleet** (`fleet`, `hr_fleet`) | Done | Cost indicators, contract renewals | P3 |
| **Lunch** (`lunch`) | Missing | Orders, suppliers, balances | P3 |
| **Helpdesk** (Enterprise) | Done: tickets, teams, SLA, saved replies, merge, reports | Working-hours calendar, email gateway, ratings (`rating`), portal, live chat, knowledge links | P1 |
| **Documents** (Enterprise) | Done: folders, versions, tags, trash, share links | Sign, spreadsheet, OCR, workspace rules | P2 |
| **Knowledge** (Enterprise) | Done, with revisions and restore | Templates, embeds, comments | P3 |
| **Sign** (Enterprise) | Partial: requests, drawn or typed signatures, certificate with file fingerprint | Templates, signing order, fields placed on pages | P3 |
| **Subscriptions** (`mysubscription`) | Done | Renewal and upsell, payment tokens, churn reports, close reasons | P2 |
| **Rental** (Enterprise) | Missing | Rental pricing, pickup and return, availability planner | P3 |
| **Calendar** (`calendar`, `google_calendar`, `microsoft_calendar`) | Partial: meetings, attendees, RSVP, busy warning, month and agenda views | Recurrence, reminders, appointment booking, availability pages, Google and Outlook sync | P2 |
| **Discuss and mail** (`mail`, `mail_bot`, `mail_group`, `mail_tracking`) | Partial: chatter, activities | Channels and direct messages, mail aliases and inbound gateway, mail templates by model, tracking of opens, mailing lists | P1 |
| **Email marketing** (`mass_mailing*`, `link_tracker`, `utm`) | Partial: lists, plain-text campaigns, opens, unsubscribe | HTML templates and builder, A/B test, UTM and click tracking, bounces | P3 |
| **Marketing automation** (Enterprise) | Missing | Journeys with triggers and delays | P3 |
| **SMS** (`sms`, `sms_twilio`, `*_sms`) | Missing | Gateway and templates, marketing SMS | P2 |
| **Events** (`event*`, `website_event*`) | Partial: events, public registration, ticket codes, check-in | Paid tickets, booths, tracks, badges | P3 |
| **Surveys** (`survey`) | Partial: questions, public link, results | Scoring, certification, branching | P3 |
| **Social marketing** (`social_media`, Enterprise `social`) | Missing | Posting and statistics | P3 |
| **Website** (`website`, `website_blog`, `website_forum`, `website_form`, `website_links`) | Partial: pages, blog, contact form | Page builder, forum, forms to lead or ticket, SEO, custom domains | P2 |
| **eCommerce** (`website_sale*`) | Missing | Shop, cart, checkout, payment, delivery, wishlist, reviews, abandoned cart | P2 |
| **eLearning** (`website_slides*`) | Missing | Courses, quizzes, certificates | P3 |
| **Live chat** (`im_livechat`) | Missing | Visitor chat, operators, chatbot, rating | P2 |
| **Point of sale** (`point_of_sale`, `pos_*`, 31 addons) | Done (large) | Bill splitting by item, refund to gift card, self-order kiosk (`pos_self_order`), more payment terminals | P2 |
| **Dashboards and spreadsheet** (`spreadsheet*`, `board`) | Partial: pivot, favourites | Graph view, dashboards composer, spreadsheet | P2 |
| **Data tools** (`base_import`, `data_recycle`, `base_automation`) | Done: import, export, automation with actions (activity, note, set field, email, webhook) | Multi-step flows, scheduled rules, data cleaning rules | P2 |
| **Auth and security** (`auth_totp`, `auth_oauth`, `auth_ldap`, `auth_passkey`, `auth_password_policy`, `auth_timeout`) | Partial: 2FA, reset, password policy, session timeout | OAuth login (Google, Microsoft), LDAP, passkeys | P1 |
| **IoT and printers** (`iot_*`, `printer`) | Missing | Scale, printers, scanners boxes | P3 |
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
2. Mail gateway (inbound aliases to lead, ticket, applicant) and tracking.
3. ~~Calendar and meetings~~ done; still to do: recurrence, reminders, appointments.
4. Payment provider interface with Stripe and one Bangladesh gateway; online invoice payment.
5. ~~OAuth client credentials for the API, password policy and session timeout~~ done; still to do: SSO (OIDC, SAML), authorization-code with PKCE, atomic batch endpoint.
6. ~~CRM depth: assignment, scoring, duplicate merge~~ done; still to do: lead conversion into account plus contact plus opportunity in one step, web-to-lead form, email-to-lead.
7. Sales depth: ~~commissions~~ done; still to do: kits, delivery methods and carriers, volume discounts.
8. Inventory depth: multi-step routes, removal rules, packages, FIFO and standard costing, barcode screens, dropship.
9. Manufacturing depth: work centres, routings, by-products, partial production, unbuild, shop floor, subcontracting.
10. Finance depth: tax groups, dimensions, cash rounding, bank feeds, per-line deferral, e-invoicing, Bangladesh country pack.
11. Projects depth: ~~dependencies, milestones~~ done; still to do: recurring tasks, profitability; timesheet timer and approval.
12. Helpdesk depth: ~~canned responses, merge~~ done; still to do: working-hours calendar, escalation, ratings; live chat.
13. Report and dashboard builder, graph view; custom objects and record types.
14. ~~Share links for documents, sign~~ done; ~~knowledge revisions~~ done, templates still to do.
15. ~~Website, blog, contact form~~ done; eCommerce on top of payments and delivery still to do.
16. Email marketing, SMS, surveys; then events, rental, maintenance, lunch, eLearning.
17. Territories, forecast rollups, field service, partner portal.
