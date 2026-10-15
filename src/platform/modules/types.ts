import type { Tx } from "../db/pool";

/** Row filter, stored as data so admins can edit it without running code. */
export type Cond = { field: string; op: "eq" | "neq" | "in" | "is_null"; value?: unknown };
export type Predicate = { all: Cond[] };

export type Action = "read" | "write" | "create" | "delete";

export interface GroupDef {
  key: string; // "<module>.<name>"
  label: string;
  implies?: string[];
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
  /** Seed data after the declarative parts are registered. */
  install?(ctx: ModuleCtx): Promise<void>;
  /** Extra cleanup before owned tables are emptied. */
  uninstall?(ctx: ModuleCtx): Promise<void>;
  /** Return a message to refuse deleting this module's data (e.g. posted ledger entries exist). */
  dataGuard?(ctx: ModuleCtx): Promise<string | null>;
}
