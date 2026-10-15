# Meloo: notes for Claude

Modular business platform (see README and `docs/`). TypeScript, Next.js, direct Postgres (`pg`), no ORM yet.

## Commands
- `npm run db:up` / `db:down` / `db:reset`: Postgres in Docker on port 55432.
- `npm run db:migrate`: apply all module migrations (idempotent, checksummed).
- `npm run meloo -- <cmd>`: tenant, user and module CLI. `npm run seed:dev` makes a demo company with logins (see `scripts/seed-dev.ts`).
- `npm test`: vitest; DB tests need `db:up`. They TRUNCATE the `tenant` table, so never point them at real data.
- `npm run typecheck`, `npm run build`.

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
