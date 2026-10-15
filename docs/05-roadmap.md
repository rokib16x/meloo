# 05 · Roadmap

Each phase ends with something a real business can use.

## Phase 0 – Foundation (2–3 weeks) · in progress, see README for what is built
Repo, docker compose (Postgres, MinIO), migration runner, module manifest loader, auth and roles,
tenancy with RLS, audit log, custom fields, i18n (English/Bangla), CI with database tests.
Also in this phase (see [07](07-apps-and-permissions.md)): the **Apps manager** (install, disable, uninstall, upgrade
with dry-run plans) and the full **permission stack** (groups, roles, ACLs, record rules, menu and field visibility,
test-as-user), because every later module depends on them.
**Exit:** two tenants cannot see each other's data (tested); a sample module installs and uninstalls cleanly;
the permission matrix tests pass for a sample module with three roles.

## Phase 1 – Core (6–8 weeks)
Org tree, parties, catalog with variants and units, sales, purchasing, inventory with lots, expiry, owner and
FEFO/FIFO, accounting-lite (double-entry ledger, analytic tags, invoices, payments, bank/cash journals,
Bangladesh chart and VAT), basic reports.
**Exit:** import → receive → sell → invoice → pay runs end to end and the books balance, with property tests
on rounding and reversals.

## Phase 2 – Coldchain pack for Bonton (4–6 weeks)
LC and landed cost, owner-stock locations, storage contracts, daily weight snapshots, monthly invoice runs,
vehicles, trips, crew pay, asset depreciation, the four Bonton reports.
**Exit:** one real Bonton month reproduced and reconciled with their manual figures.

## Phase 3 – POS engine and food packs (8–10 weeks)
Offline PWA POS, shifts and cash drawer, payments, receipts, kitchen display, tables, recipes and ingredient deduction,
promotions and loyalty. Packs: `cafe` (smallest), then `restaurant`.
**Exit:** a cafe runs a full day offline-tolerant with a clean daily close.

## Phase 4 – Retail and pharmacy (6–8 weeks)
Barcode and scale items, multi-counter, returns, stock take, reorder; pharmacy drug master, generics, Rx capture,
controlled register, near-expiry workflow.
**Exit:** a supershop and a pharmacy pilot each complete a week of real trading.

## Phase 5 – Chain and interior (6–8 weeks)
Outlet tree policies, HQ menu/price push, transfers, commissary, delivery dispatch, franchise reporting.
Interior pack: BOQ quotes, phases, milestone billing, client portal.

## Phase 6 – Bundle builder
Packs defined as data (modules + presets + seed + roles) so a new business type is mostly configuration.

## Sequencing note
Bonton goes first because its requirements already exist and it proves inventory, accounting and metered billing.
If a paying restaurant or cafe client appears sooner, swap Phase 2 and Phase 3; the core does not change.
