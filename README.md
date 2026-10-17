# Meloo

An open-source, self-hostable business platform. One small **core** (companies, people, permissions, apps, files, API) and a set of **apps** that you switch on per company: sales, inventory, accounting, manufacturing, HR, projects, helpdesk and more. Every company's data is kept apart by the database itself, and every screen is available in English and Bangla.

The structure follows the open ERP tradition (core apps, glue modules that connect two apps, roles per app). Meloo is its own code base: no code, names or assets from other products are used.

## Status

Working and tested: about 50 modules, over 900 automated tests, and CI on every push. It is under active development and has not had a 1.0 release, so expect changes. What is still missing is listed honestly in [docs/13-gap-analysis.md](docs/13-gap-analysis.md).

## Quick start

Needs Node 22+ and Docker.

```bash
npm install
cp .env.example .env
npm run db:up          # Postgres 17 in Docker (port 55432)
npm run db:migrate     # apply every module's SQL migrations
npm run seed:dev       # a demo company with sample data and logins (see scripts/seed-dev.ts)
MELOO_COOKIE_SECURE=false npm run dev   # open the printed address, company "demo"
npm test               # unit and database tests (needs db:up)
```

The command line manages companies, users and apps: `npm run meloo -- modules list|plan|install|disable|uninstall --tenant demo`, `tenant create`, `user create` (run it with no arguments for help). `MELOO_COOKIE_SECURE=false` is only for plain-http local testing; cookies are `Secure` in production.

## The apps

| Group | Apps |
|---|---|
| Sales | Contacts, CRM (pipeline, forecast, lead scoring, duplicates), Sales (quotes, credit limits, targets, commissions), Online shop, Subscriptions |
| Point of sale | Registers, Restaurant, Retail, Pharmacy, restaurant chains |
| Finance | Accounting (ledger, reconciliation, budgets, deferrals), Invoicing (with online payment links), Fixed assets, Import and landed costs |
| Supply chain | Inventory (lots, serials, putaway, counts, barcode scan), Purchase, Manufacturing (work centres, work orders, shop floor screen, by-products), Quality, Maintenance, Fleet, Cold storage |
| People | People (time off, accruals, attendance), Payroll, Recruitment, Planning, Expenses |
| Services | Projects and timesheets, Helpdesk, Calendar, Appointments (public booking pages) |
| Marketing | Email Marketing, Surveys, Events, Website |
| Documents | Documents (versions, share links), Knowledge (articles with history), Sign, Dashboards (boards of live tiles from any app), To-do, Discuss (channels and direct messages), Inbound mail (email to tickets and leads) |

Every app has its own menu with Reporting and Configuration entries, search and filters on lists, status bars and conversation threads on records, and permissions down to single fields. [docs/15-feature-status.md](docs/15-feature-status.md) lists every feature, where its code lives and what is not built.

## The platform

- **Isolation:** every table has a company id and row-level security that is enforced by Postgres; the application role cannot bypass it.
- **Permissions:** groups, roles, per-entity access, record rules, per-field rules, per-outlet scope, an audit log.
- **Sign-in:** scrypt passwords, server-side sessions, two-factor, lockout, a company sign-in policy (password strength, idle sign-out).
- **API:** a declared REST API with tokens (read or write, limited by area), OAuth 2 client credentials, signed webhooks, a change feed and batch import and export.
- **Automation:** rules that plan activities, leave notes, set fields, send emails or call webhooks when a record changes; scheduled jobs; approvals.
- **Files, mail, reports:** file store with a virus-scan hook, an outbox with retries, editable email wording, reports by email.
- **Languages:** English and Bangla for every screen, with a test that fails if a text has no translation.

## Documentation

| Read | For |
|---|---|
| [docs/01-scope.md](docs/01-scope.md) and [docs/02-architecture.md](docs/02-architecture.md) | What Meloo is for and how it is built |
| [docs/07-apps-and-permissions.md](docs/07-apps-and-permissions.md) | Apps, roles and the permission model |
| [docs/11-design-system.md](docs/11-design-system.md) | The screen kit and how to build a screen |
| [docs/12-api-spec.md](docs/12-api-spec.md) and [docs/api/](docs/api/) | The REST API |
| [docs/14-screen-spec.md](docs/14-screen-spec.md) | How screens and menus are organised |
| [docs/13-gap-analysis.md](docs/13-gap-analysis.md) | What is missing, and the build order |
| [docs/15-feature-status.md](docs/15-feature-status.md) | Everything that is built, with where it lives |

## Contributing

Run `npm run typecheck` and `npm test` before you push. The rules that matter (tenant tables, migrations, permissions, translations) are in [docs/02-architecture.md](docs/02-architecture.md) and [docs/11-design-system.md](docs/11-design-system.md).
