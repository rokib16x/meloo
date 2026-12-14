import { randomBytes } from "node:crypto";
import { z } from "zod";
import { setPasswordTx } from "@/platform/auth/session";
import { INVITE_TTL_MS, issueLinkTx } from "@/platform/auth/reset";
import { withTenant } from "@/platform/db/tx";
import { check, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { renderMail } from "@/platform/mail/templates";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export interface PortalInvoice { id: string; number: string; kind: "out_invoice" | "out_refund"; invoice_date: string; due_date: string; currency: string | null; total: string; residual: string; overdue: boolean }
export interface PortalAccount { party: { id: string; name: string }; invoices: PortalInvoice[]; owed: { currency: string | null; amount: string }[] }

/**
 * Give a customer a sign-in for the portal. They get an email with a link to choose their password. Staff only (invoice editors).
 * The sign-in belongs to this one customer: it can read nothing else, however the address is changed.
 */
export async function inviteToPortal(ctx: Ctx, input: { partyId: string }): Promise<{ email: string }> {
  const d = check(z.object({ partyId: uuid("Choose a customer.") }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "billing.invoice", "write");
    const party = (await tx.query("SELECT id, name, email, is_customer FROM party WHERE id = $1", [d.partyId])).rows[0];
    if (!party || !party.is_customer) throw new UserError("That isn't a customer.");
    if (!party.email) throw new UserError(`${party.name} has no email address. Add one on the contact first.`);
    const email = (party.email as string).trim().toLowerCase();
    const company = (await tx.query("SELECT name FROM tenant")).rows[0]?.name as string;
    let userId: string;
    const existing = (await tx.query("SELECT u.id, l.party_id FROM app_user u LEFT JOIN portal_link l ON l.user_id = u.id WHERE u.email = $1", [email])).rows[0];
    if (existing) {
      if (existing.party_id !== d.partyId) throw new UserError("Someone with that email already has a sign-in here. Use a different address for the portal.");
      userId = existing.id as string;
    } else {
      userId = (await tx.query("INSERT INTO app_user (tenant_id, email, name) VALUES ($1,$2,$3) RETURNING id", [ctx.tenantId, email, party.name])).rows[0].id as string;
      await setPasswordTx(tx, ctx.tenantId, userId, randomBytes(24).toString("base64url"), true);
      const role = (await tx.query("SELECT id FROM role WHERE name = 'Portal Customer' AND module = 'billing'")).rows[0];
      if (!role) throw new UserError("The customer portal role is missing. Upgrade the Invoicing app.");
      await tx.query("INSERT INTO user_role (tenant_id, user_id, role_id) VALUES ($1,$2,$3)", [ctx.tenantId, userId, role.id]);
      await tx.query("INSERT INTO portal_link (tenant_id, user_id, party_id, created_by) VALUES ($1,$2,$3,$4)", [ctx.tenantId, userId, d.partyId, ctx.userId]);
    }
    const link = await issueLinkTx(tx, ctx.tenantId, userId, INVITE_TTL_MS);
    await queueMail(tx, ctx.tenantId, { to: email, ...(await renderMail(tx, "portal_invite", { name: party.name, company, link })) });
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'portal.invite','party',$3,$4)", [ctx.tenantId, ctx.userId, d.partyId, JSON.stringify({ email })]);
    return { email };
  });
}

/** Is this person already invited? (Staff screen.) */
export async function portalStatus(ctx: Ctx, partyId: string): Promise<{ invited: boolean }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "billing.invoice", "read");
    return { invited: !!(await tx.query("SELECT 1 FROM portal_link WHERE party_id = $1", [partyId])).rowCount };
  });
}

async function linkedParty(tx: import("@/platform/db/pool").Tx, ctx: Ctx): Promise<{ id: string; name: string }> {
  const r = (await tx.query("SELECT p.id, p.name FROM portal_link l JOIN party p ON p.id = l.party_id WHERE l.user_id = $1", [ctx.userId])).rows[0];
  if (!r) throw new UserError("This sign-in isn't linked to a customer.");
  return r;
}

/** Everything a customer sees: their posted invoices and credit notes, and what they still owe by currency. Nothing of anyone else's. */
export async function portalAccount(ctx: Ctx): Promise<PortalAccount> {
  return withTenant(ctx.tenantId, async (tx) => {
    const party = await linkedParty(tx, ctx);
    const invoices = (
      await tx.query(
        `SELECT i.id, i.number, i.kind, i.invoice_date::text, i.due_date::text, i.currency, i.total::text,
                (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0))::numeric(20,2)::text AS residual,
                (i.kind = 'out_invoice' AND EXISTS (SELECT 1 FROM invoice_due_open d WHERE d.invoice_id = i.id AND d.due_date < current_date AND d.residual > 0)) AS overdue
           FROM invoice i WHERE i.party_id = $1 AND i.status = 'posted' AND i.kind IN ('out_invoice', 'out_refund') ORDER BY i.invoice_date DESC, i.number DESC LIMIT 300`,
        [party.id],
      )
    ).rows as PortalInvoice[];
    const owed = new Map<string, number>();
    for (const i of invoices) if (i.kind === "out_invoice") owed.set(i.currency ?? "", (owed.get(i.currency ?? "") ?? 0) + Math.round(Number(i.residual) * 100));
    return { party, invoices, owed: [...owed].filter(([, c]) => c > 0).map(([cur, c]) => ({ currency: cur || null, amount: (c / 100).toFixed(2) })) };
  });
}

export interface PortalInvoiceView extends PortalInvoice { company: string; ref: string | null; subtotal: string; tax_total: string; rounding: string; delivery_address: string | null; incoterm: string | null; incoterm_place: string | null; lines: { description: string; qty: string; unit_price: string; discount_pct: string; tax_rate: string; line_subtotal: string }[]; payments: { on: string; amount: string; from: string | null }[] }

export async function portalInvoice(ctx: Ctx, id: string): Promise<PortalInvoiceView> {
  return withTenant(ctx.tenantId, async (tx) => {
    const party = await linkedParty(tx, ctx);
    const inv = (
      await tx.query(
        `SELECT i.id, i.number, i.kind, i.invoice_date::text, i.due_date::text, i.currency, i.total::text, i.subtotal::text, i.tax_total::text, i.rounding::text, i.delivery_address, i.incoterm, i.incoterm_place, i.ref,
                (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0))::numeric(20,2)::text AS residual, false AS overdue,
                (SELECT name FROM tenant) AS company
           FROM invoice i WHERE i.id = $1 AND i.party_id = $2 AND i.status = 'posted' AND i.kind IN ('out_invoice', 'out_refund')`,
        [id, party.id],
      )
    ).rows[0];
    // The same answer for "not yours" and "doesn't exist".
    if (!inv) throw new UserError("That invoice wasn't found.");
    const lines = (await tx.query("SELECT description, qty::text, unit_price::text, discount_pct::text, tax_rate::text, line_subtotal::text FROM invoice_line WHERE invoice_id = $1 ORDER BY seq", [id])).rows;
    const payments = (await tx.query("SELECT a.allocated_on::text AS on, a.amount::text, COALESCE(p.number, r.number) AS from FROM invoice_allocation a LEFT JOIN payment p ON p.id = a.payment_id LEFT JOIN invoice r ON r.id = a.refund_id WHERE a.invoice_id = $1 ORDER BY a.created_at", [id])).rows;
    return { ...inv, lines, payments } as PortalInvoiceView;
  });
}
