# 07 · Apps (install / remove) and permissions

Goal: a tenant admin opens **Apps**, installs or removes features the way ERP does, and every
feature is governed by roles, record rules and menu visibility. This doc describes the design and the
ERP evidence it is based on.

## 1. What ERP does (evidence)
Probed read-only on an ERP 19.0+e instance (Apps and Settings metadata).

| Observation | Value |
|---|---|
| Module lifecycle states | `uninstalled`, `to install`, `installed`, `to upgrade`, `to remove`, `uninstallable` |
| Modules by state | 1,159 uninstalled, 335 installed, 4 uninstallable (≈1,500 modules available) |
| Module record fields | `dependencies_id`, `exclusion_ids`, `auto_install`, `application`, `category_id`, `license`, `demo`, `module_type`, `icon`, `sequence`, `latest_version`, `to_buy` |
| Object access rules (`ir.model.access`) | 1,566 rows: group × model × read/write/create/delete |
| Record rules (`ir.rule`) | 563 rows; e.g. "mrp_workorder multi-company" is `global`, domain `[('company_id','in',company_ids)]` |
| Groups (`res.groups`) | 123, each tied to an app "privilege" and chained by `implied_ids` |
| Group ladder example | Sales: *User: Own Documents Only* → *User: All Documents* → *Administrator* (each implies the one below) |
| Menus | 742, of which 364 restricted to groups |
| Field-level groups | 0 on this instance (feature exists in ERP, not used here) |

Inferred from the ERP's documented behaviour (not observed here): installing resolves dependencies and
`auto_install` glue; global record rules are AND-ed, group rules are OR-ed; uninstalling removes the
data the module created.

## 2. Design: the Apps manager

### Module catalogue vs installed state
- **Catalogue** = manifests shipped in the build (`modules/*/manifest.ts`).
- **State** = a row per module per tenant in `module_state`.
- Because the app is a Next.js build, all first-party code ships in the build and **install = activation**
  (run migrations, seed data, register permissions and menus). Third-party modules need a rebuild or a
  plugin directory loaded at start; that is a later feature.

```
state (as built in Phase 0): no row = available
                             install   → installed ⇄ disabled
                             uninstall → no row (data, permissions and menus removed)
(the ERP's transitional states to_install / to_upgrade / to_remove are not needed: each change runs in
 one database transaction, so it either completes or leaves nothing behind. `failed` is therefore
 not stored; the error is returned to the caller. Upgrade state arrives with versioned migrations.)
```

### Manifest
```ts
export default defineModule({
  name: 'pharmacy', version: '0.1.0',
  category: 'Retail', application: true, icon: 'pill', sequence: 40,
  depends: ['catalog', 'inventory', 'pos'],
  autoInstallWith: [],                  // glue modules list the set that triggers them
  excludes: [],                         // cannot coexist
  permissions: [                        // groups this module registers
    { key: 'pharmacy.user', label: 'Pharmacy: Pharmacist', implies: ['pos.user'] },
    { key: 'pharmacy.admin', label: 'Pharmacy: Administrator', implies: ['pharmacy.user'] },
  ],
  access: [ /* group × model × CRUD + custom actions */ ],
  rules:  [ /* record rules, see §3 */ ],
  menus:  [ /* menu tree with required groups */ ],
  migrations: './schema', seed: './seed', hooks: { postInstall, preUninstall },
})
```

### Install flow
1. **Plan (dry run):** resolve transitive `depends`, add `autoInstallWith` glue whose triggers are all present,
   check `excludes`, show the list ("Installing Pharmacy also installs Inventory, POS and 2 glue modules").
2. Lock (`pg_advisory_lock` per tenant), take a backup marker.
3. For each module in dependency order: run its migrations, load seed data, register groups, ACLs, rules,
   menus, custom field defs, report definitions, sequences; record every created row in `module_data`
   (module, table, row id, `noupdate` flag) – the equivalent of the ERP's external-id ownership.
4. Run `postInstall`, set state `installed`, bump the registry version so running servers reload the menu and permission caches.
5. Any failure rolls back the **whole** install (dependencies included) and the error is shown in the UI.

### Uninstall flow (safer than the ERP's default)
1. **Plan:** list dependents that must go too (reverse dependency closure) and what data will be affected
   (counts per table). Core modules are protected.
2. Two choices:
   - **Disable (default):** hide menus, block new records, keep all data and ledger entries. Reversible.
   - **Uninstall and delete data:** only allowed when no posted ledger or stock movements reference the module's
     records; otherwise it is refused or the data is archived. An export download is offered first.
3. Run `preUninstall`, remove module-owned rows via `module_data`, empty the module's per-tenant rows (`ownedTables`), remove groups, ACLs,
   rules and menus, set state `uninstalled`.
4. Users and roles that referenced removed groups lose them cleanly (no dangling references).

### Upgrade
Compare manifest version with stored version; run pending migrations in order; `noupdate` seed rows are not overwritten.

### Apps screen
Cards grouped by category with search, status badge, `Install`, `Disable`, `Uninstall`, `Upgrade`,
a dependency graph, and a "what will happen" preview before any change. Only users with `base.apps_admin` see it.

### Shared schema note (decided while building Phase 0)
All tenants share one set of tables, so **module migrations run once per deployment** (`npm run db:migrate`),
not per install. *Install* for a tenant means activation: register permissions and menus, seed data, mark
the module installed. *Uninstall* deletes that tenant's rows, never the tables, because other tenants may use them.
A module may refuse data deletion with a `dataGuard` (for example when posted ledger entries exist); disabling always works.

## 3. Design: permissions and roles
Six layers, checked in this order. Deny by default.

| # | Layer | ERP analogue | Behaviour |
|---|---|---|---|
| 1 | **Module gate** | module installed | A feature that is not installed has no routes, menus or API. |
| 2 | **Menu / screen visibility** | `ir.ui.menu` groups | Menus and screens show only for allowed groups. |
| 3 | **Object access (ACL)** | `ir.model.access` | group × entity × read / write / create / delete, plus **custom actions** (approve, void, refund, price override, export). |
| 4 | **Record rules** | `ir.rule` | Row filters. *Global* rules (tenant, company, outlet scope) always apply, *group* rules widen access. Compiled to SQL `WHERE`; tenant isolation is also enforced by Postgres RLS. |
| 5 | **Field-level** | field `groups` | Hide or make read-only sensitive fields (cost price, margin, salary) per group. |
| 6 | **Approvals** | Studio approvals | Rules such as "discount > 10% needs manager" or "refund > 500 needs owner". |

### Groups, privileges and roles
- A **group** is one permission level for one app (the ERP's "privilege" with a ladder, e.g. Sales: Own → All → Admin);
  higher levels **imply** lower ones.
- A **role** is a named bundle of groups a tenant admin can edit without code (e.g. *Cashier*, *Branch manager*,
  *Pharmacist*, *Store keeper*, *Accountant*, *Area manager*, *Owner*). Packs ship sensible default roles.
- A user has roles; each role assignment can be **scoped** to an outlet, a region or the whole company, so
  "manager at outlet A" differs from "area manager".
- Special system groups: `base.user`, `base.apps_admin` (install/remove apps), `base.security_admin`
  (edit roles and rules), `base.superadmin` (break-glass, audited, not assignable by tenants).

### Enforcement design
- **One choke point:** every service call goes through `authorize(ctx, entity, action, record?)`; UI hiding is
  convenience only, never security.
- Queries use `scoped(ctx, entity)` which injects record-rule predicates; raw SQL outside it is blocked by lint.
- Permission results are cached per user and invalidated by the registry version.
- Audit log records who changed roles, rules, installs and removals, and sensitive actions.
- **Test as user:** admins can preview the app as a role or user (read-only) to verify access.

### Example matrix (Restaurant pack)
| Role | Menus | Can do | Row scope |
|---|---|---|---|
| Cashier | POS | create orders, take payment | own shift, own outlet |
| Waiter | POS tables | create/edit open orders | own outlet |
| Kitchen | Kitchen display | update item status | own outlet stations |
| Branch manager | POS, Inventory, Reports | void, refund ≤ limit, stock count, close day | own outlet |
| Area manager | Reports, Inventory | read all, approve transfers | outlet subtree |
| Accountant | Accounting, Reports | post, reverse, close period | whole company, no POS edit |
| Owner | all | all incl. cost and margin fields | whole company |

## 4. Data model sketch
```
module_state(tenant_id, module, version, state, installed_at, error)
module_data(tenant_id, module, entity, row_id, noupdate)

perm_group(id, tenant_id?, key, label, app, level, system bool)
perm_group_implies(group_id, implied_group_id)
role(id, tenant_id, name, system bool) ; role_group(role_id, group_id)
user_role(user_id, role_id, scope_type, scope_id)         -- scope: company | region | outlet

acl(id, module, group_id, entity, can_read, can_write, can_create, can_delete, actions text[])
record_rule(id, module, entity, group_id NULL=global, predicate jsonb, applies_to text[])
field_rule(id, module, entity, field, group_id, mode: hidden|readonly)
menu(id, module, parent_id, label, route, group_ids[], sequence)
approval_rule(id, entity, condition jsonb, approver_role_id, ...)
```
Predicates are a small JSON expression language (`{"outlet_id": {"in": "$user.outlet_ids"}}`) compiled to SQL,
so admins can edit rules safely without code execution.

## 5. Edge cases to design for
- Uninstalling a module whose data is referenced by posted accounting: refuse or archive (default disable).
- Two modules that extend the same table: extension tables avoid column conflicts; uninstall drops only its own.
- Installing in a multi-company tenant: per-company activation of a module vs tenant-wide (start tenant-wide).
- Concurrency: one install/uninstall at a time per tenant (advisory lock); other requests see "maintenance".
- Rollback: backup marker before install and uninstall; migrations must be idempotent.
- Lockout: cannot remove the last user holding `base.security_admin` or `base.apps_admin`.

## 6. Tests (must exist before the UI)
Install and uninstall every module alone and in combination; install → uninstall leaves the schema equal to before;
permission matrix tests per role (allowed and denied cases); record-rule tests that prove outlet A cannot read outlet B;
cross-tenant isolation tests; lockout protection.
