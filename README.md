# Meloo

An open-source, self-hostable business platform: one small **core** plus **industry packs**.
Restaurants, coffee shops, supershops, pharmacies, interior firms, restaurant chains and
cold-chain trading/logistics companies (like Bonton Foods) all run on the same engines;
a pack is the set of modules, screens, roles and seed data for one kind of business.

Status: **Phase 0 (foundation) in progress.** The module system, tenancy and permission core work and are tested;
there is no sign-in, no business app and no install button in the browser yet.

## Quick start
Needs Node 22+ and Docker.

```bash
npm install
cp .env.example .env
npm run db:up          # Postgres 17 in Docker (port 55432)
npm run db:migrate     # apply every module's SQL migrations
npm run meloo -- tenant create "Demo Co" demo
npm run meloo -- modules install --tenant demo notes_tags
npm run dev            # http://localhost:3000/apps
npm test               # unit + database tests (needs db:up)
```

CLI: `npm run meloo -- modules list|plan|install|disable|uninstall --tenant demo …` (run with no arguments for help).

## What exists
| Area | Where | Notes |
|---|---|---|
| Module manifests, validation, dependency order | `src/platform/modules/{define,catalogue}.ts` | cycles, unknown deps, group visibility and namespaces are rejected at load |
| Install planner (deps, glue, exclusions, cascade) | `src/platform/modules/resolver.ts` | pure functions, unit tested |
| Install, disable, uninstall, data guards, audit | `src/platform/modules/installer.ts` | one transaction per change, advisory lock per tenant |
| SQL migrations per module, checksummed | `src/platform/db/migrate.ts` | edited-after-applied migrations are refused |
| Tenant isolation | Postgres row-level security + `withTenant()` | app role is not superuser, cannot bypass RLS |
| Permissions: groups, roles, ACL, record rules, menus | `src/platform/security/` | custom actions supported; deny by default |
| Sample modules | `modules/{base,notes,notes_tags,notes_digest}` | prove dependencies, glue, rules and uninstall |

## Not built yet (planned in Phase 0/1)
Sign-in and sessions, Apps screen actions (install/disable from the browser), role editor UI, field-level
permissions, approvals, outlet/region scopes, custom fields, jobs, files, i18n, "last admin" lockout guard,
module upgrades, CI. Record rules apply to read, write and delete; create-time checks come with the first real module.

| Doc | What it covers |
|---|---|
| [brand/BRAND.md](brand/BRAND.md) | Name, logo, colours, type, voice (preview: `brand/preview.html`) |
| [01-scope](docs/01-scope.md) | Goals, non-goals, who it is for |
| [02-architecture](docs/02-architecture.md) | Stack (direct Postgres), modules, tenancy, money, offline |
| [03-verticals](docs/03-verticals.md) | Every business type mapped onto shared engines |
| [04-bonton-pack](docs/04-bonton-pack.md) | Bonton Foods requirements mapped to engines and data model |
| [05-roadmap](docs/05-roadmap.md) | Phases with exit criteria |
| [06-integration](docs/06-integration.md) | How all packs share one database, ledger and stock |
| [07-apps-and-permissions](docs/07-apps-and-permissions.md) | Install/remove features like ERP Apps, roles and access control |

Inspiration: the *structure* of ERP (core apps, auto-installed glue modules, extension by
inheritance). No ERP or the commercial ERP code, names or assets are used.
