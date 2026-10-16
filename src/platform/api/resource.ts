import type { Ctx } from "../security/authorize";

/**
 * A resource is declared once and served everywhere: REST, the discovery endpoints, the OpenAPI document and the contract tests.
 * Reads are generic (declared columns, filters compiled to parameterised SQL, permission and record rules applied); writes and actions
 * always go through the module's own service, so validation, numbering, locks and the audit trail are never bypassed.
 */
export type FieldType = "text" | "integer" | "decimal" | "money" | "boolean" | "date" | "datetime" | "enum" | "ref" | "json";

export interface ApiField {
  type: FieldType;
  /** Column on the table (default: the snake_case of the API name). */
  column?: string;
  /** SQL expression instead of a column, using alias `r` for the table and aliases from `joins`. Always read-only. */
  expr?: string;
  required?: boolean;
  readOnly?: boolean;
  enum?: string[];
  /** Name of the resource this field points to (the value is that record's id). */
  ref?: string;
  description?: string;
  /** Allow `sort=` on this field (default true). */
  sortable?: boolean;
  /** Allow `filter[...]` on this field (default true). */
  filterable?: boolean;
}

export interface ApiAction {
  description: string;
  /** Statuses the action is allowed from (status field of the resource). Omit when not state-bound. */
  from?: string[];
  /** The input fields the action accepts, for the documentation. */
  input?: Record<string, { type: FieldType; required?: boolean; description?: string }>;
  run(ctx: Ctx, id: string, body: Record<string, unknown>): Promise<unknown>;
}

export interface ApiResource {
  name: string;
  singular: string;
  title: string;
  /** Entity name in the module manifest, for permissions and record rules. */
  entity: string;
  table: string;
  /** Extra SQL joins after `FROM (scoped table) r`. */
  joins?: string;
  fields: Record<string, ApiField>;
  /** The field that names a record when it is expanded elsewhere (default `name`). */
  label?: string;
  /** SQL expressions searched by `q`. */
  search?: string[];
  /** Default sort, `-field` for descending. */
  defaultSort: string;
  statusField?: string;
  /** Field used as the record's version for If-Match (a timestamp column). */
  versionField?: string;
  /** Soft-delete column: DELETE sets it false and list hides inactive unless include=archived. */
  activeField?: string;
  create?(ctx: Ctx, body: Record<string, unknown>): Promise<{ id: string }>;
  update?(ctx: Ctx, id: string, body: Record<string, unknown>): Promise<unknown>;
  remove?(ctx: Ctx, id: string): Promise<unknown>;
  actions?: Record<string, ApiAction>;
  /** Extra data on a single record (lines, notes). */
  detail?(ctx: Ctx, id: string): Promise<Record<string, unknown>>;
  events?: string[];
}

export function defineResource(r: ApiResource): ApiResource {
  return r;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public field?: string, public details?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

export const snake = (n: string): string => n.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
