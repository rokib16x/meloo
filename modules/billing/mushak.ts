import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const SETUP = "billing.setup";
const INVOICE = "billing.invoice";

export interface Company { legal_name: string | null; bin: string | null; address: string | null; phone: string | null; email: string | null }

export async function getCompany(ctx: Ctx): Promise<Company & { trade_name: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    const r = (await tx.query("SELECT (SELECT name FROM tenant) AS trade_name, c.legal_name, c.bin, c.address, c.phone, c.email FROM (SELECT 1) x LEFT JOIN billing_company c ON TRUE")).rows[0];
    return { trade_name: r.trade_name, legal_name: r.legal_name ?? null, bin: r.bin ?? null, address: r.address ?? null, phone: r.phone ?? null, email: r.email ?? null };
  });
}

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const companyInput = z.object({
  legalName: optional(160),
  bin: z.string().trim().optional().transform((v) => (v ?? "").replace(/[\s-]/g, "") || null).refine((v) => v === null || /^([0-9]{9}|[0-9]{13})$/.test(v), "A BIN has 13 digits (9 for older registrations)."),
  address: optional(300),
  phone: optional(40),
  email: z.string().trim().max(200).optional().transform((v) => v || null).refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address."),
});

export async function saveCompany(ctx: Ctx, input: z.input<typeof companyInput>): Promise<void> {
  const d = check(companyInput, input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "write");
    await tx.query(
      `INSERT INTO billing_company (tenant_id, legal_name, bin, address, phone, email) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id) DO UPDATE SET legal_name = $2, bin = $3, address = $4, phone = $5, email = $6, updated_at = now()`,
      [ctx.tenantId, d.legalName, d.bin, d.address, d.phone, d.email],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity) VALUES ($1,$2,'billing.company.save',$3)", [ctx.tenantId, ctx.userId, SETUP]);
  });
}

export interface MushakLine { seq: number; description: string; qty: string; unit: string | null; unit_price: string; discount_pct: string; value: string; vat_rate: string; vat: string; total: string }
export interface Mushak63 {
  number: string; issued_at: string; due_date: string;
  seller: Company & { trade_name: string };
  buyer: { name: string; legal_name: string | null; bin: string | null; address: string | null };
  lines: MushakLine[];
  totals: { value: string; vat: string; total: string };
  /** Cash rounding on the invoice, and the amount payable after it (the total when there is none). */
  rounding: string;
  payable: string;
  missing: string[];
}

/**
 * The data for a VAT challan (Mushak 6.3) of a posted customer invoice: who sold, who bought, each line's value without VAT, its VAT rate and VAT, and the totals.
 * `missing` lists what a real challan needs and the books do not have yet (the seller's BIN and address), so the screen can say so instead of printing a half-empty form.
 */
export async function mushak63(ctx: Ctx, invoiceId: string): Promise<Mushak63> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 2);
    const seen = (await tx.query("SELECT 1 FROM (SELECT * FROM invoice WHERE ${scope}) i WHERE i.id = $1".replace("${scope}", scope.sql), [invoiceId, ...scope.params])).rowCount;
    if (!seen) throw new UserError("That invoice isn't available.");
    const i = (await tx.query(
      `SELECT i.number, i.kind, i.status, i.rounding::text AS rounding, i.total::text AS payable, i.posted_at::text AS issued_at, i.invoice_date::text AS invoice_date, i.due_date::text AS due_date, p.name, p.legal_name, p.tax_id, concat_ws(', ', p.address_line, p.city) AS address
         FROM invoice i JOIN party p ON p.id = i.party_id WHERE i.id = $1`,
      [invoiceId],
    )).rows[0];
    if (!i) throw new UserError("That invoice isn't available.");
    if (i.kind !== "out_invoice") throw new UserError("A VAT challan is for customer invoices.");
    if (i.status !== "posted") throw new UserError("Post the invoice first: a challan is issued for a posted invoice.");
    const lines = (await tx.query(
      `SELECT l.seq, l.description, l.qty::text, u.name AS unit, l.unit_price::text, l.discount_pct::text, l.line_subtotal::text AS value, l.tax_rate::text AS vat_rate, l.tax_amount::text AS vat, (l.line_subtotal + l.tax_amount)::text AS total
         FROM invoice_line l LEFT JOIN product pr ON pr.id = l.product_id LEFT JOIN uom u ON u.id = pr.uom_id WHERE l.invoice_id = $1 ORDER BY l.seq`,
      [invoiceId],
    )).rows as MushakLine[];
    const t = (await tx.query("SELECT COALESCE(sum(line_subtotal), 0)::numeric(20,2)::text AS value, COALESCE(sum(tax_amount), 0)::numeric(20,2)::text AS vat, COALESCE(sum(line_subtotal + tax_amount), 0)::numeric(20,2)::text AS total FROM invoice_line WHERE invoice_id = $1", [invoiceId])).rows[0];
    const seller = await (async () => {
      const r = (await tx.query("SELECT (SELECT name FROM tenant) AS trade_name, c.legal_name, c.bin, c.address, c.phone, c.email FROM (SELECT 1) x LEFT JOIN billing_company c ON TRUE")).rows[0];
      return { trade_name: r.trade_name as string, legal_name: (r.legal_name as string | null) ?? null, bin: (r.bin as string | null) ?? null, address: (r.address as string | null) ?? null, phone: (r.phone as string | null) ?? null, email: (r.email as string | null) ?? null };
    })();
    const missing: string[] = [];
    if (!seller.bin) missing.push("your BIN");
    if (!seller.address) missing.push("your address");
    return {
      number: i.number, issued_at: i.issued_at ?? i.invoice_date, due_date: i.due_date, seller,
      buyer: { name: i.name, legal_name: i.legal_name, bin: i.tax_id, address: i.address || null }, lines, totals: t, rounding: i.rounding ?? "0", payable: i.payable, missing,
    };
  });
}
