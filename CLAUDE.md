# Meloo: notes for Claude

Modular business platform (see README and `docs/`). TypeScript, Next.js, direct Postgres (`pg`), no ORM yet.

## Commands
- `npm run db:up` / `db:down` / `db:reset`: Postgres in Docker on port 55432.
- `npm run db:migrate`: apply all module migrations (idempotent, checksummed).
- `npm run meloo -- <cmd>`: tenant, user and module CLI. `npm run seed:dev` makes a demo company with logins (see `scripts/seed-dev.ts`).
- `npm test`: vitest; DB tests need `db:up`. They run in a separate `meloo_test` database (made by `tests/global-setup.ts`) and TRUNCATE its `tenant` table, so the demo company in `meloo` survives.
- `npm run typecheck`, `npm run build`. To check a build while the dev server runs, use `MELOO_DIST_DIR=.next-check npx next build` (a plain build overwrites the dev server's `.next` and breaks its server actions). After adding new server actions or new modules, restart the dev server (stop it, `rm -rf .next`, start it) or the new forms fail with `$$FORM_ACTION` errors; then run `npm run db:migrate` and `npm run meloo -- modules upgrade --all` so the demo company gets new tables and permissions.

## Rules that matter
- Every tenant table has `tenant_id`, RLS enabled and FORCED, policy `tenant_id = app_tenant()`. New tables copy `modules/notes/migrations/0001_note.sql`.
- App code runs through `withTenant(tenantId, tx => …)` as role `meloo_app`. `withAdmin` is only for migrations and provisioning.
- Never edit a migration that has been applied; add a new numbered file in the module's `migrations/`.
- A module defines only names inside its own namespace (`notes.*`). Declare groups, ACLs, rules, menus, roles and entities in its manifest; register new modules in `modules/index.ts`.
- Access checks go through `src/platform/security/authorize.ts` (`can`, `selectScoped`, `assertRowAccess`), never raw SQL on business tables from request code.
- Money is `numeric`, never float. Ledger and stock are append-only (see `docs/02-architecture.md`).
- Brand tokens live in `brand/tokens.css`; use the variables, not raw colours.
- Anything a signed-in person triggers must pass their user id as the actor (`installModules(..., session.userId)`) so the permission check and audit trail happen inside the transaction.
- Sessions: only `src/platform/auth/session.ts` touches the `session` table. Never log or store raw session tokens or passwords.
- Outlet-aware data: give the entity `outletColumn` in the manifest (NOT NULL outlet id; head-office rows use the company root outlet) and the platform filters reads/changes and checks creates (`assertCanCreateAt`). Only groups marked `scopable: true` may be assigned per outlet, and the catalogue refuses a scopable group on an entity without `outletColumn`.
- Changing a manifest (groups, ACLs, rules, menus, roles)? Bump its `version`; existing tenants pick it up with `npm run db:migrate` then `npm run meloo -- modules upgrade --all`.
- Foreign keys between tenant tables must be composite `(tenant_id, x_id) REFERENCES x (tenant_id, id)` (give the referenced table `UNIQUE (tenant_id, id)`). Plain FKs are not filtered by row-level security and would let one company reference another's rows. `tests/schema.test.ts` fails the build if you forget, and also checks RLS is enabled and every module table is listed in `ownedTables`.
- Module data access: use `src/platform/data/crud.ts` (`listRows`, `insertRow`, ...) inside `withTenant`; put validation (zod) and friendly errors in the module's `service.ts`. Throw `UserError` for messages a person can act on.
- Numeric columns come back from `pg` as strings. Keep money and quantities as strings in TypeScript and do arithmetic in SQL (`numeric`).
- Ledger tables (stock movements, balances, value) are append-only for the app role: it can INSERT only, balances are written by SECURITY DEFINER triggers, and the module lists them in `appendOnlyTables` so uninstall is refused once they hold rows. The app role cannot take row locks on them (that needs UPDATE), so serialise operations with `pg_advisory_xact_lock`, and let the database constraints be the backstop.
- Cost and value fields are hidden unless the person holds the `view_cost` action (see `inventory/service.ts`): strip them in the service, not in the page.
- Record-rule groups are OR-ed, so a group that carries a narrow rule (e.g. "own orders") must not imply a group that carries a wider one (e.g. "read all"), or the wide rule wins. Keep "own" and "all" ladders separate and give the top group an explicit all-rows rule.
- Business documents freeze when they leave draft via `doc_lines_guard` / `doc_delete_guard` (base/0007). Pass generated columns and progress counters as trigger arguments (generated columns are not computed yet inside BEFORE triggers).
- Money in reports and totals is computed in SQL (`numeric`) and returned as strings; never add money with JavaScript numbers. The entry editor's running totals are a visual aid only; the database refuses unbalanced entries at posting.
- The ledger is posted-immutable (`move_update_guard`, `doc_lines_guard`, `move_tag_guard`); other modules create entries with `createPostedMoveTx` inside their own transaction so a document and its accounting commit together.
- Cross-module reactions use `emit`/`onEvent` (src/platform/events.ts): handlers run inside the emitter's transaction and only for companies that have the handler's module installed. Register handlers in `modules/<glue>/hooks.ts` and import that file from `modules/index.ts`.
- Documents that book to the ledger (invoices, payments, stock valuation) use `postSystemEntryTx` / `reverseSystemEntryTx` from the accounting service: trusted code, no per-person accounting permission, but the database still enforces balance, numbering, period lock and immutability.
- Glue modules (`autoInstallWith`) own the link between two apps (sales_stock, purchase_billing, stock_account...). Keep each app usable without the other.
- UI shell (ERP-style): the top bar, app launcher and per-app section menu come from `src/app/ui/nav.ts` (`APP_NAV`, keyed by the app's menu route). A new app adds its icon, colour and sections there; do not add per-app nav bars inside pages. Font is Satoshi (Fontshare) with Hind Siliguri for Bangla; use tokens and the shared classes in `globals.css` (`table.data`, `.btn`, `.badge`, `.card`, `.toolbar`).
- Business-type bundles live in `src/bundles/` (definition list in `index.ts`, sample data in `demo/`). A new pack should get (or join) a bundle there: its apps, the roles needed to use them, and a demo seeder. The sample data runs as the person setting up, so it exercises the real permission checks; `tests/bundles.test.ts` applies every bundle with its demo, so a missing role or a changed service shows up there.
- Translations: wrap user-visible text in `t("English text")` (`await getT()` in server components and actions, `useT()` in client components) and add the Bangla to `src/i18n/bn.ts`; `tests/i18n.test.ts` fails if a `t("…")` text has no Bangla entry. Never build sentences by joining pieces: use one text with `{placeholders}`. Messages from services (`UserError`) are still English; translate them at the action layer when a screen needs it.
- Screens use the shared kit in `src/app/ui/kit/` (control panel, search schema, view switcher, stat buttons, line grid, chatter, dashboard cards). Start from `src/app/sales/page.tsx` and `docs/11-design-system.md` (section 13, "How to use it"). Notes and planned activities on any record come from `Chatter` (`record_note`, `record_activity`).
