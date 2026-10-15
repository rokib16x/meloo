import type { Tx } from "../db/pool";

/** Row filter, stored as data so admins can edit it without running code. */
export type Cond = { field: string; op: "eq" | "neq" | "in" | "is_null"; value?: unknown };
export type Predicate = { all: Cond[] };

export type Action = "read" | "write" | "create" | "delete";

export interface GroupDef {
  key: string; // "<module>.<name>"
  label: string;
  implies?: string[];
  /** May be granted for one region or outlet only. Groups without this are company-wide, whatever scope the role has. */
  scopable?: boolean;
}
export interface AclDef {
  group: string;
  entity: string;
  read?: boolean;
  write?: boolean;
  create?: boolean;
  delete?: boolean;
  /** Custom actions this group may perform (approve, export, refund, ...). */
  actions?: string[];
}
export interface RuleDef {
  name: string;
  entity: string;
  /** Omit for a global rule (always applies, AND-ed). Group rules are OR-ed. */
  group?: string;
  predicate: Predicate;
  appliesTo?: Exclude<Action, "create">[];
}
export interface MenuDef {
  key: string;
  label: string;
  parent?: string;
  route?: string;
  groups?: string[];
  sequence?: number;
}
export interface RoleDef {
  name: string;
  groups: string[];
}
export interface EntityDef {
  table: string;
  /**
   * Column holding the outlet each row belongs to (NOT NULL, HQ-level rows use the company outlet).
   * When set, the platform restricts every read, change and create to the outlets the user is scoped to.
   */
  outletColumn?: string;
  /** Reference data shared by every outlet (e.g. batches). Scopable groups may read it; it is not filtered by outlet. */
  shared?: boolean;
}

export interface ModuleCtx {
  tx: Tx;
  tenantId: string;
  /** Remember a seed row so uninstall can delete it. */
  record(table: string, rowId: string, noupdate?: boolean): Promise<void>;
}

export interface ModuleManifest {
  name: string;
  version: string;
  label: string;
  category: string;
  application?: boolean;
  /** Core module: always installed, cannot be disabled or removed. */
  protected?: boolean;
  depends?: string[];
  /** Glue module: installs itself when every listed module is installed. */
  autoInstallWith?: string[];
  excludes?: string[];
  groups?: GroupDef[];
  acl?: AclDef[];
  rules?: RuleDef[];
  menus?: MenuDef[];
  /** Default roles shipped with the module. */
  roles?: RoleDef[];
  /** Entities (permission targets) this module owns, mapped to their table. */
  entities?: Record<string, EntityDef>;
  /** Tables whose per-tenant rows are deleted on uninstall, children first. */
  ownedTables?: string[];
  /**
   * Append-only tables (ledgers). The app role can only insert into them, so uninstalling is refused once they
   * hold rows for the tenant; disable the module instead. Rows go away only when the whole company is deleted.
   */
  appendOnlyTables?: string[];
  /** Seed data after the declarative parts are registered. */
  install?(ctx: ModuleCtx): Promise<void>;
  /** Runs after permissions and menus are reconciled when a tenant moves to a newer version. */
  upgrade?(ctx: ModuleCtx, fromVersion: string): Promise<void>;
  /** Extra cleanup before owned tables are emptied. */
  uninstall?(ctx: ModuleCtx): Promise<void>;
  /** Return a message to refuse deleting this module's data (e.g. posted ledger entries exist). */
  dataGuard?(ctx: ModuleCtx): Promise<string | null>;
}
