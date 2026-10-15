import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, listRows, updateRow } from "@/platform/data/crud";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import type { Ctx } from "@/platform/security/authorize";
import { fieldAccessTx, redactRows } from "@/platform/security/fields";
import { catalogue } from "../index";
import { IMPORT_MAX_ROWS, parseCsvObjects, yes, type ImportResult } from "@/platform/csv";

const ENTITY = "contacts.party";

export interface Party {
  id: string;
  kind: "person" | "company";
  name: string;
  legal_name: string | null;
  email: string | null;
  phone: string | null;
  tax_id: string | null;
  address_line: string | null;
  city: string | null;
  country: string;
  is_customer: boolean;
  is_supplier: boolean;
  is_active: boolean;
  notes: string | null;
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const partyInput = z.object({
  kind: z.enum(["person", "company"]).default("company"),
  name: z.string().trim().min(1, "Enter a name.").max(200),
  legalName: text(200),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address.")]).transform((v) => v || null).nullable().optional(),
  phone: text(40),
  taxId: text(40),
  addressLine: text(300),
  city: text(100),
  country: z.string().trim().length(2, "Use a two-letter country code, like BD.").toUpperCase().default("BD"),
  isCustomer: z.boolean().default(false),
  isSupplier: z.boolean().default(false),
  isActive: z.boolean().default(true),
  notes: text(2000),
});
export type PartyInput = z.input<typeof partyInput>;

function parse(input: PartyInput) {
  const r = partyInput.safeParse(input);
  if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Check the details and try again.");
  return r.data;
}

function columns(d: ReturnType<typeof parse>): Record<string, unknown> {
  return {
    kind: d.kind,
    name: d.name,
    legal_name: d.legalName ?? null,
    email: d.email ?? null,
    phone: d.phone ?? null,
    tax_id: d.taxId ?? null,
    address_line: d.addressLine ?? null,
    city: d.city ?? null,
    country: d.country,
    is_customer: d.isCustomer,
    is_supplier: d.isSupplier,
    is_active: d.isActive,
    notes: d.notes ?? null,
  };
}

function friendly(err: unknown): never {
  if (uniqueViolation(err)?.includes("tax_id")) throw new UserError("Another contact already has this BIN/TIN.");
  if (pgCode(err) === "23503") throw new UserError("This contact is used by other records and can't be deleted. Mark it inactive instead.");
  throw err;
}

export async function createParty(ctx: Ctx, input: PartyInput): Promise<Party> {
  const data = columns(parse(input));
  return withTenant(ctx.tenantId, (tx) => insertRow<Party>(tx, ctx, catalogue, ENTITY, data)).catch(friendly);
}

export async function updateParty(ctx: Ctx, id: string, input: PartyInput): Promise<Party> {
  const data = columns(parse(input));
  return withTenant(ctx.tenantId, (tx) => updateRow<Party>(tx, ctx, catalogue, ENTITY, id, data, { locked: "ignore" })).catch(friendly);
}

export async function deleteParty(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, ENTITY, id)).catch(friendly);
}

/** The contact as the person may see it: fields hidden by a field rule (the tax number, say) are left out. */
export function getParty(ctx: Ctx, id: string): Promise<Party> {
  return withTenant(ctx.tenantId, async (tx) => (await redactRows(tx, ctx, ENTITY, [await getRow<Party>(tx, ctx, catalogue, ENTITY, id)]))[0]!);
}

/** Which contact fields this person can't see or change, so forms can hide or disable them. */
export const partyAccess = (ctx: Ctx) => withTenant(ctx.tenantId, (tx) => fieldAccessTx(tx, ctx, ENTITY));

export interface PartyFilter {
  q?: string;
  role?: "customer" | "supplier";
  includeInactive?: boolean;
  page?: number;
  pageSize?: number;
}

export function listParties(ctx: Ctx, f: PartyFilter = {}): Promise<{ rows: Party[]; total: number }> {
  const size = f.pageSize ?? 25;
  return withTenant(ctx.tenantId, async (tx) => {
    // Searching must not reveal a hidden field: it is left out of the columns searched.
    const { hidden } = await fieldAccessTx(tx, ctx, ENTITY);
    const r = await listRows<Party>(tx, ctx, catalogue, ENTITY, {
      search: { columns: ["name", "legal_name", "email", "phone", "tax_id"].filter((c) => !hidden.includes(c)), q: f.q ?? "" },
      where: {
        ...(f.role === "customer" ? { is_customer: true } : f.role === "supplier" ? { is_supplier: true } : {}),
        ...(f.includeInactive ? {} : { is_active: true }),
      },
      orderBy: "name",
      limit: size,
      offset: ((f.page ?? 1) - 1) * size,
    });
    return { ...r, rows: await redactRows(tx, ctx, ENTITY, r.rows) };
  });
}

/** For other modules: pick-lists of customers or suppliers inside an existing transaction. */
export function partyOptions(tx: Tx, ctx: Ctx, role: "customer" | "supplier"): Promise<{ id: string; name: string }[]> {
  return listRows<Party>(tx, ctx, catalogue, ENTITY, { where: { [role === "customer" ? "is_customer" : "is_supplier"]: true, is_active: true }, orderBy: "name", limit: 500 }).then((r) =>
    r.rows.map((p) => ({ id: p.id, name: p.name })),
  );
}

/**
 * Create contacts from CSV text (columns: name, and optionally kind, legal_name, email, phone, tax_id, address, city, country,
 * customer, supplier, active). Each row goes through the same checks as the contact form; failures are reported by line.
 */
export async function importParties(ctx: Ctx, text: string): Promise<ImportResult> {
  const rows = parseCsvObjects(text);
  if (rows.length > IMPORT_MAX_ROWS) throw new UserError(`Import at most ${IMPORT_MAX_ROWS} rows at a time.`);
  const result: ImportResult = { created: 0, errors: [] };
  for (const [i, r] of rows.entries()) {
    try {
      await createParty(ctx, {
        kind: r.kind === "person" ? "person" : "company", name: r.name ?? "", legalName: r.legal_name ?? "", email: r.email ?? "", phone: r.phone ?? "",
        taxId: r.tax_id ?? "", addressLine: r.address ?? "", city: r.city ?? "", country: r.country || "BD",
        isCustomer: yes(r.customer, false), isSupplier: yes(r.supplier, false), isActive: yes(r.active, true),
      });
      result.created++;
    } catch (e) {
      if (!(e instanceof UserError) && !(e instanceof Error && e.name === "ForbiddenError")) throw e;
      result.errors.push(`Line ${i + 2}: ${e.message}`);
    }
  }
  return result;
}
