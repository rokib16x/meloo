# Meloo

An open-source, self-hostable business platform: one small **core** plus **industry packs**.
Restaurants, coffee shops, supershops, pharmacies, interior firms, restaurant chains and
cold-chain trading/logistics companies (like Bonton Foods) all run on the same engines;
a pack is the set of modules, screens, roles and seed data for one kind of business.

Status: **Phase 0 (foundation) in progress.** The module system, tenancy, permissions and sign-in work and are tested.
You can sign in and install, disable or uninstall apps from the browser. There are no business apps yet.

## Quick start
Needs Node 22+ and Docker.

```bash
npm install
cp .env.example .env
npm run db:up          # Postgres 17 in Docker (port 55432)
npm run db:migrate     # apply every module's SQL migrations
npm run seed:dev       # demo company, sample outlets + users (dev logins are listed in scripts/seed-dev.ts)
MELOO_COOKIE_SECURE=false npm run dev   # http://localhost:3000, sign in with company "demo"
npm test               # unit + database tests (needs db:up)
```

CLI: `npm run meloo -- modules list|plan|install|disable|uninstall --tenant demo …`, `tenant create`, `user create`
(run with no arguments for help). `MELOO_COOKIE_SECURE=false` is only for plain-http local testing; cookies are `Secure` in production.

## What exists
| Area | Where | Notes |
|---|---|---|
| Module manifests, validation, dependency order | `src/platform/modules/{define,catalogue}.ts` | cycles, unknown deps, group visibility and namespaces are rejected at load |
| Install planner (deps, glue, exclusions, cascade) | `src/platform/modules/resolver.ts` | pure functions, unit tested |
| Install, disable, uninstall, data guards, audit | `src/platform/modules/installer.ts` | one transaction per change, advisory lock per tenant |
| SQL migrations per module, checksummed | `src/platform/db/migrate.ts` | edited-after-applied migrations are refused |
| Tenant isolation | Postgres row-level security + `withTenant()` | app role is not superuser, cannot bypass RLS |
| Permissions: groups, roles, ACL, record rules, menus | `src/platform/security/` | custom actions supported; deny by default |
| Sign-in: scrypt passwords, server-side sessions, lockout after 5 failures | `src/platform/auth/` | tokens stored as hashes; all failures look identical; changing a password ends sessions |
| Apps screen: install / disable / enable / uninstall with preview | `src/app/apps/` | needs `base.apps_admin`, checked again inside the database transaction; uninstall shows the data it will delete and needs a confirmation tick |
| Users and roles: create users, assign roles, custom roles, reset passwords, activity log, forced password change | `src/platform/identity/`, `src/app/settings/` | needs `base.security_admin`; last-admin guard keeps at least one active person with each admin permission |
| Module upgrades: `reconcile` permissions, menus and roles to the shipped manifest, per tenant | `installer.ts` (`upgradeModules`) | `npm run meloo -- modules upgrade --all` after `db:migrate`; Apps screen shows "Update available" |
| Organisation tree: company → regions → outlets, admin screens | `src/platform/org/`, `src/app/settings/outlets` | needs `base.org_admin` |
| Outlet-scoped roles: a role can be given for one region or outlet; entities with an `outletColumn` are filtered and create-checked automatically | `src/platform/security/authorize.ts` | only `scopable` groups can be scoped; admin permissions are always company-wide |
| Record helper: permission-checked list/get/insert/update/delete with record rules, outlet scoping and audit | `src/platform/data/crud.ts` | modules use it instead of writing their own access code |
| Contacts (customers and suppliers) | `modules/contacts/`, `src/app/contacts/` | BIN/TIN unique per company; search, filters, roles: Reader, Staff, Manager |
| Products: units of measure with exact conversion, categories, products with batch/expiry tracking flag | `modules/catalog/`, `src/app/catalog/` | money and quantities are strings/`numeric`, never floats; roles: Viewer, Manager |
| Tenant-safe foreign keys, enforced by a schema test | `modules/base/migrations/0005`, `tests/schema.test.ts` | a plain FK would let one company reference another's row |
| Inventory: locations, batches with expiry, append-only stock ledger, balances and value kept by database triggers, FEFO/FIFO issue, transfers, counts, reversals, client-owned stock, expiry and value reports | `modules/inventory/`, `src/app/inventory/` | no negative stock (enforced in the database); the app role cannot edit or delete ledger rows; costs visible only with `view_cost`; roles: Reader, Storekeeper, Manager (all outlet-scopable) |
| Purchasing: draft → confirmed (manager) → received; exact totals; frozen once confirmed (also enforced by database triggers); gap-free numbers | `modules/purchase/`, `src/app/purchase/` | buyers see own orders, managers all; roles: Reader, Buyer, Manager |
| Purchasing + Inventory (glue, installs itself): goods receipts that put stock in at the order's price, partial receipts, all-or-nothing | `modules/purchase_stock/` | role: Goods Receiver |
| Sales: quotes → orders (confirm), exact totals with discount and tax, discounts only with the `discount` permission, frozen once confirmed, service lines count as delivered | `modules/sales/`, `src/app/sales/` | salespeople see own, managers all; roles: Reader, Salesperson, Manager |
| Sales + Inventory (glue, installs itself): deliveries that issue stock earliest-expiry-first (or FIFO), recording each batch's cost; partial deliveries, all-or-nothing | `modules/sales_stock/` | role: Deliverer |
| Accounting core: chart of accounts (starter chart), journals, double-entry ledger (draft → posted, balanced, numbered, frozen after posting in the database), reversals, period lock, analytic tags on every line (business line, vehicle, cold room...), trial balance, profit and loss (per tag too), balance sheet, general ledger, customer/supplier balances | `modules/accounting/`, `src/app/accounting/` | outlet-scoped accountants; roles: Reader, Accountant, Chief Accountant (reverse, lock, configure) |
| Invoicing: customer invoices, supplier bills, credit/debit notes (numbered INV/BILL/CN/DN), posting books to the ledger in the same transaction, cancel = reverse, payments in/out with auto or manual application, VAT report by rate, aged receivables/payables that reconcile to the ledger | `modules/billing/`, `src/app/billing/` | database refuses over-allocation and edits to posted documents; roles: Reader, Billing Clerk, Billing Manager |
| Glue that installs itself: Sales + Invoicing (invoice what was delivered), Purchasing + Invoicing (bill what was received), Inventory + Accounting (every stock movement valued into the ledger: stock / goods received not billed / cost of goods sold / adjustments; books reconcile to the stock records) | `modules/{sales_billing,purchase_billing,stock_account}/` | in-process events run inside the same transaction (`src/platform/events.ts`); a closed period blocks stock moves instead of leaving the books behind |
| Imports: letters of credit (margin deposit and charges booked) and landed costs (duty, freight, clearing, port): spread over received goods by value or quantity to the cent, onto stock still held (batch cost rises) and into cost of goods for what is already sold; supplier bill clears the clearing account | `modules/landed_cost/`, `src/app/imports/` | stock revaluation is a guarded, recorded function; ledger still reconciles to the stock records; roles: Reader, Import Clerk, Import Manager |
| Cold storage rental: rooms, contracts per client (room rent with discount, rate per kg per day, extras), the client's goods in a client-owned stock location (never our valuation), daily weight worked out from the stock ledger and saved as evidence, monthly invoice (pro-rated rent, kg-days, extra charges, VAT, tags), advances applied, income per client per month | `modules/coldstorage/`, `src/app/coldstorage/` | `npm run meloo -- coldstorage snapshot --tenant <slug>` is the daily job; roles: Reader, Operator, Manager |
| Fleet: vans (each gets its own "Vehicle" tag), trips (client, route, price), trip costs (we paid / client paid), crew pay per trip (driver and helper), crew advances deducted from pay, completing a trip books costs and crew pay tagged with the van and Transport and drafts the client's invoice; profit per van straight from the ledger | `modules/fleet/`, `src/app/fleet/` | completed trips are frozen (database triggers); roles: Reader, Dispatcher, Fleet Manager |
| Fixed assets: register with cost, salvage and life, optional purchase booking, monthly straight-line depreciation (idempotent, last month absorbs rounding, tagged with the asset's tags), disposal with gain or loss; a van bought with the fleet app becomes an asset automatically | `modules/assets/`, `modules/fleet_assets/`, `src/app/assets/` | depreciation entries are append-only; roles: Reader, Clerk, Manager |
| Cold chain pack: one install brings accounting, invoicing, landed cost, cold storage, fleet and assets, seeds the Trading / Cold storage / Transport business lines and a Cold Chain Manager role; reports for profit by business line, profit per van, cold storage billed per client per month, and the asset register (each part shown only if the user may read it) | `modules/pack_coldchain/`, `src/app/coldchain/` | roles: Cold Chain Manager |
| Point of sale: registers per outlet, cash shifts (float in, drawer counted out, difference booked as cash over/short), a touch till with search or barcode scan, split cash/card/mobile payments with change, manager-only discounts and price changes, refunds that can put goods back; each sale takes stock out (FEFO) and posts to the ledger in its own journal | `modules/pos/`, `modules/pos_stock/`, `modules/pos_accounting/`, `src/app/pos/` | receipts are append-only; roles: Cashier, POS Manager (and the stock variants when Inventory is installed) |
| Restaurant and cafe: floor of tables with one open tab each (or takeaway), items with choices (size, milk, extras; min/max rules, extra prices), send to kitchen or bar as separate tickets, a kitchen screen (new / preparing / ready) that refreshes itself, manager-only voids once sent, pay through the till; recipes use up ingredients from stock when the tab is paid (a shortage never blocks payment and is recorded), with cost and margin per serving | `modules/restaurant/`, `modules/restaurant_stock/`, `src/app/restaurant/` | menu items are Service products; roles: Waiter, Kitchen, Restaurant Manager (and the stock variants) |
| Retail: carton and pack barcodes (scan one, add the whole pack), price lists with quantity breaks, per-customer lists (wholesale, staff), date windows and an on/off switch; the till shows list prices as you build the basket | `modules/retail/`, `modules/retail_pos/`, `src/app/retail/` | roles: Retail Reader, Retail Manager |
| Pharmacy: medicines marked over the counter, prescription or controlled; prescriptions with prescriber, validity and what is left to dispense; the till refuses prescription medicine unless a pharmacist sells it against a valid prescription (controlled only to the named patient); batch picking with expiry warnings at the till, expired batches never sold; a dispensing log with batch, patient, prescriber and pharmacist | `modules/pharmacy/`, `modules/pharmacy_pos/`, `src/app/pharmacy/` | dispensing log is append-only; roles: Pharmacy Technician, Pharmacist, Pharmacist (counter) |
| Chain and franchise: outlet groups across regions, franchise terms per outlet (franchisee, royalty %, marketing %), central menus (an outlet on a menu sells only what is on it, and its till shows only that), price pushes (draft, review, push; per outlet or group, from a start date; cancel anytime; a price list or manager price still wins), franchise report (net sales after refunds, average sale, royalty and marketing fees per outlet and per franchisee; franchisees see only their own outlets), and drafted royalty invoices (once per franchisee and period) | `modules/chain/`, `modules/chain_pos/`, `modules/chain_billing/`, `src/app/chain/` | price pushes are append-only history; roles: Franchisee, Chain Reader, Chain Manager |
| Interior projects: projects with their own ledger tag; quotations broken into phases with the cost we expect per line (margin shown), drafts editable, sent quotations frozen, revisions as new versions; accepting a quotation creates the project's phases (contract value and budget each), the contract, and the agreed installments (on acceptance, when a phase is done, on a date, at handover); progress per phase; site costs booked to the ledger with the project tag (reversible); materials issued from stock to a project; variations that add to the contract; installments drafted as invoices tagged with the project; portfolio of contract, budget, spent, invoiced and forecast margin | `modules/interior/`, `modules/interior_billing/`, `modules/interior_stock/`, `src/app/interior/` | accepted quotations, costs and installments are append-only; roles: Interior Reader, Interior Sales, Site Engineer, Project Manager |
| Platform security and operations: rate limiting on sign-in and recovery (per address and per account, counted in Postgres); self-service password reset with one-time hashed links and a mail outbox; TOTP two-factor sign-in with encrypted secrets, recovery codes and replay protection; background jobs with a worker (`npm run jobs`), retries with growing waits, schedules, and a token-protected `/api/jobs/run` for hosts without a worker | `src/platform/security/`, `src/platform/auth/`, `src/platform/jobs/`, `src/platform/mail/` | production needs `MELOO_SECRET_KEY`, `MELOO_BASE_URL`; set `MELOO_SMTP_URL` to send mail |
| File attachments on any record (contacts, products, orders, invoices, projects, prescriptions, contracts): allowed types only, content checked against the type, size and storage quota limits, readable only by people who can read the record, served in a sandbox as the verified type, removals hidden at once and purged after a week; bytes on disk under `MELOO_FILES_DIR` behind a swappable store | `src/platform/files/`, `src/app/api/files/`, `src/app/ui/attachments.tsx` | scanning for malware is not included: put the files directory behind your own scanner if you accept files from the public |
| Custom fields ("Extra details"): a company adds its own fields (text, long text, number, date, yes/no, choice; required or optional) to contacts, products, orders, invoices, projects, prescriptions and contracts from Settings; values are checked by kind, shown in a box on each record, changeable only by people who may change the record, switched off without losing data, and a field's kind is locked once values exist | `src/platform/customfields/`, `src/app/ui/custom-fields.tsx`, `src/app/settings/fields/` | defined by security administrators |
| Approvals: rules that hold an action (confirm a purchase order, confirm a sales order, post an invoice or bill) from a chosen amount until someone in a chosen group approves; tiered by amount, the person who asked can't approve (unless a rule allows it), an approval is good for seven days and for the amount approved, rejections need a reason, requests survive the refused action and appear in an inbox for approvers | `modules/approvals/`, `src/app/approvals/` | any module can add a guarded action by emitting `approval.check` before it goes ahead |
| Field-level permissions: a security administrator hides a field (a product's cost, a contact's tax number) from most roles, or makes it read-only for all but some; hidden fields are left out of records and lists, can't be found by searching, can't be changed (a screen that omits it leaves the stored value alone), and the system's own logic still reads the real values; enforced in the shared record layer and applied on products and contacts | `src/platform/security/fields.ts`, `src/app/settings/field-rules/` | other modules opt in with `redactRows` on what they show and `guardWrite` on what they save; screens built on raw SQL are not covered until they do |
| Languages (English and Bangla): each person's own language (remembered on their account and in a cookie, falling back to the browser's), switchable from the top bar and before sign-in; the shell, sign-in and recovery pages, home, settings and set-up screens are translated, with a test that fails if a text passed to `t("…")` has no Bangla entry; numbers and dates follow the language while amounts keep Western digits; untranslated texts show in English | `src/i18n/` | add a language by adding a catalogue file and listing it in `src/i18n/index.ts` |
| Business-type bundles: pick restaurant, coffee shop, supershop, pharmacy, chain and franchise, interior company, cold chain trading, or trading and distribution; Meloo switches on the right apps (with their glue), gives the person setting up the roles to use them (only if they may manage roles), and can add sample data that runs through the same permission checks as any user; a new company is offered the choice on its first screen; also `npm run meloo -- bundle apply --tenant <slug> --user <email> <bundle> --demo` | `src/bundles/`, `src/app/apps/bundles/` | setup is recorded per company, so sample data is never added twice |
| Data in and out: CSV export of products, contacts and stock; CSV import of products and contacts (every row goes through the normal checks and permissions, bad rows are listed by line); reorder points with a low-stock list; invitations by email so nobody sets another person's password | `src/platform/csv.ts`, `modules/inventory` | exports neutralise spreadsheet formulas |
| Printing and the app on a phone: every receipt, invoice, order and quotation prints cleanly (and "Save as PDF" from the print dialog); installable web app with an offline page (pages and data are never cached) | `src/app/ui/print-button.tsx`, `public/sw.js` | |
| Integration: API tokens that act as their owner (`GET /api/v1/products`, `/contacts`, `/stock`), and signed webhooks for business events with retries, blocked from private network addresses | `src/platform/api`, `src/platform/webhooks.ts`, Settings → API and webhooks | |
| Retail extras: promotions (percent or amount off from a quantity, for a period) applied by the till on top of price lists; loyalty points earned on named-customer sales and taken back on refunds, kept as an append-only ledger | `modules/retail`, `modules/retail_pos/hooks.ts` | |
| Bank reconciliation: upload a statement (CSV, duplicates ignored), exact-amount matching to posted entries, automatic matching of the unambiguous ones, summary of what differs | `modules/accounting/bank.ts` | |
| Safety: optional virus scan of uploads through any command (`MELOO_SCAN_COMMAND`, fails closed); background worker starts with the dev server | `src/platform/files/scan.ts`, `instrumentation.ts` | |
| Accounting and invoicing, the ERP way: named taxes and payment terms on invoices, customer follow-ups for overdue invoices, partner ledger, cash flow, budgets against actual, recurring entries | `modules/billing`, `modules/accounting/extras.ts` | the full feature-by-feature comparison and what is missing is in [08-feature-comparison](docs/08-feature-comparison.md) |
| Finance, the ERP way: foreign currencies with daily rates, exchange gains and losses and period-end revaluation; year-end closing; fiscal positions; batch payments; bank reconciliation including one bank line to several entries; instalments excepted | `modules/accounting`, `modules/billing` | |
| Customer portal and shareable quotes: a customer signs in to see only their own invoices, or opens a private link to read a quote and accept it by name | `modules/billing/portal.ts`, `modules/sales/share.ts` | |
| Sales and purchasing extras: quotation templates, optional lines, price lists and promotions on quotes, supplier prices, suggested orders from reorder points, requests for quotation | `modules/sales`, `modules/purchase`, `modules/purchase_stock/suggest.ts` | |
| Inventory extras: stock counts, serial numbers, product variants | `modules/inventory/counts.ts`, `modules/catalog` | |
| Till extras: gift cards, points as payment, offline selling that resends safely, roll-printer receipts, customer display | `modules/retail`, `src/app/pos/register/` | the offline page copy needs a browser that allows service workers |
| Platform extras: emailed reports, editable email wording, home overview, API write access | `modules/base/reports.ts`, `src/platform/mail/templates.ts` | |
| Sample modules | `modules/{base,notes,notes_tags,notes_digest}` | prove dependencies, glue, rules and uninstall |

## Not built yet
The full list, app by app, is in [08-feature-comparison](docs/08-feature-comparison.md). The main gaps:

- Instalment payment terms and early-payment cash discounts; tax groups and withholding; bank feeds.
- Putaway rules, packages, multi-step warehouse routes.
- Splitting a bill by item at the till.
- Blanket orders, drop shipping, drawn signatures.
- A pivot or dashboard builder.
- Messages raised by services (not screens) are still English.

| Doc | What it covers |
|---|---|
| [brand/BRAND.md](brand/BRAND.md) | Name, logo, colours, type, voice (preview: `brand/preview.html`) |
| [01-scope](docs/01-scope.md) | Goals, non-goals, who it is for |
| [02-architecture](docs/02-architecture.md) | Stack (direct Postgres), modules, tenancy, money, offline |
| [03-verticals](docs/03-verticals.md) | Every business type mapped onto shared engines |
| [04-bonton-pack](docs/04-bonton-pack.md) | Bonton Foods requirements mapped to engines and data model |
| [05-roadmap](docs/05-roadmap.md) | Phases with exit criteria |
| [06-integration](docs/06-integration.md) | How all packs share one database, ledger and stock |
| [08-feature-comparison](docs/08-feature-comparison.md) | What the ERP's apps do, what Meloo has, and what is missing |
| [09-feature-spec](docs/09-feature-spec.md) | The complete build list: every app, its screens, records, workflows, reports, status and build order |
| [12-api-spec](docs/12-api-spec.md) | The API contract: conventions, auth, filters, actions, events, and ERP and ERPNext compatibility |
| [api/](docs/api/README.md) | Every API resource (165) with fields, states, actions and the ERP and ERPNext equivalents |
| [features/](docs/features/sales.md) | Per-app checklists of every option (600+), read from the reference systems' settings |
| [10-screen-catalogue](docs/10-screen-catalogue.md) | Per record type: stages, buttons, tabs, fields, list columns and filters |
| [11-design-system](docs/11-design-system.md) | How screens look and behave, measurements, and the shared components to build |
| [07-apps-and-permissions](docs/07-apps-and-permissions.md) | Install/remove features like ERP Apps, roles and access control |

Inspiration: the *structure* of ERP (core apps, auto-installed glue modules, extension by
inheritance). No ERP or the commercial ERP code, names or assets are used.
