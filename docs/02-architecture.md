# 02 · Architecture

## Stack (decided)
- **Language:** TypeScript end to end.
- **App:** Next.js (UI and API routes) as a *modular monolith*; split services later only if needed.
- **Database:** PostgreSQL accessed directly through a typed query layer (Drizzle or Kysely),
  versioned SQL migrations. No BaaS.
- **Jobs:** `pg-boss` (queue inside Postgres) for invoices runs, daily snapshots, sync.
- **Realtime:** Postgres `LISTEN/NOTIFY` fanned out by server-sent events (kitchen display, stock alerts).
- **Files:** S3-compatible storage (local disk in dev, MinIO or S3 in production).
- **Auth:** own sessions, argon2 password hashing, roles and permissions tables, optional TOTP.
- **Local dev:** one `docker compose` with Postgres, MinIO and the app.

## Modules
A module is a folder with a manifest:

```
modules/inventory/
  manifest.ts      name, version, depends[], autoInstallWith[], permissions[]
  schema/          migrations owned by this module
  services/        domain logic (the only code that writes this module's tables)
  ui/              screens
  seed/            optional sample data
```

- `depends`: modules that must be installed first.
- `autoInstallWith`: glue modules that switch on when all listed modules are present
  (e.g. `sales+inventory -> sales_stock`). This is the Odoo pattern worth keeping.
- A module may add columns to another module's table only through a declared extension
  (extension table keyed by the base id), never by editing the base migration.

## Layers
```
Packs        restaurant · cafe · supershop · pharmacy · chain · interior · coldchain
Engines      pos · inventory · metered-billing · dispatch · projects · reservations · pricing
Core         org · parties · catalog · sales · purchasing · accounting · documents · workflow
Platform     auth · permissions · custom fields · audit · notifications · jobs · files · i18n
```

## Tenancy and organisation
- `tenant` (the customer) → `company` (legal entity) → `outlet` (branch, warehouse, counter group).
- Every business table carries `tenant_id`; Postgres **row-level security** enforces it.
  Each request runs `SET LOCAL app.tenant_id = …` inside its transaction.
- Chains: outlets form a tree (HQ → region → outlet). Menus, price lists and policies
  are defined high and overridden low.

## Money, quantity and ledger rules
- Money is `numeric(20,4)` plus a currency code; never floats. Rounding rules live in one function.
- Quantities are `numeric(20,6)` with a unit of measure and conversions.
- Accounting is an **append-only double-entry ledger**. Corrections are reversals, never updates.
- Every ledger line carries analytic tags: `business_line`, `outlet`, plus free tags
  (`vehicle`, `cold_room`, `project`). Profit per van/outlet/project is a query, not a duplicate entry.
- Stock is an **append-only movement table** (`from_location → to_location`, lot, owner, qty).
  On-hand is derived. Valuation layers sit beside movements (FEFO/FIFO/average).
- Documents (orders, invoices, receipts) have a state machine; posting is the only step that writes the ledger.

## Custom fields and workflow
- `custom_field_def(entity, key, type, rules)` plus a `jsonb` column on extensible tables.
- Status sets, approval rules and numbering sequences are rows, editable per tenant.

## POS offline
The POS is a PWA. Orders are written locally (IndexedDB), each with a client-generated UUID and
a device sequence, then pushed through an idempotent sync endpoint. The server accepts replays safely,
and conflicts are limited to stock levels, which are reconciled by movements, not overwritten.

## Reporting
Reports read the ledger and movements through SQL views, with materialised daily rollups
for dashboards. Report definitions (columns, filters, groupings) are data so packs can ship their own.

## Security and audit
Role-based permissions per module action, row-level security for tenancy, field-level audit trail
for money and stock documents, soft-delete only, secrets in env, backups documented.

## Risks to manage early
- Accounting correctness (reversals, rounding, period close) – write property tests first.
- Offline sync edge cases – design the idempotency key before building the POS.
- Regulated domains (pharmacy, VAT) – validate rules with a local professional before release.
