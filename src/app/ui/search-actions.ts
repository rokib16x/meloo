"use server";

import { requireSession } from "@/platform/auth/next";

export interface Hit { group: string; label: string; hint: string; href: string }

/** The command palette's search: a few records of each kind the person may see. Anything they may not read is simply left out. */
export async function searchAction(q: string): Promise<Hit[]> {
  const s = await requireSession();
  const term = q.trim();
  if (term.length < 2) return [];
  const out: Hit[] = [];
  const run = async (f: () => Promise<Hit[]>) => {
    try {
      out.push(...(await f()));
    } catch {
      // not allowed, or the app isn't installed
    }
  };
  await Promise.all([
    run(async () => (await (await import("@modules/catalog/service")).listProducts(s, { q: term, pageSize: 5 })).rows.map((p) => ({ group: "Products", label: p.name, hint: p.sku, href: `/catalog/products/${p.id}` }))),
    run(async () => (await (await import("@modules/contacts/service")).listParties(s, { q: term, pageSize: 5 })).rows.map((p) => ({ group: "Contacts", label: p.name, hint: p.email ?? p.phone ?? "", href: `/contacts/${p.id}` }))),
    run(async () => (await (await import("@modules/billing/service")).listInvoices(s, { q: term, pageSize: 5 })).rows.map((i) => ({ group: "Invoices", label: i.number ?? "Draft", hint: i.party_name, href: `/billing/${i.id}` }))),
    run(async () => (await (await import("@modules/sales/service")).listSalesOrders(s, { q: term, pageSize: 5 })).rows.map((o) => ({ group: "Sales orders", label: o.number, hint: o.customer_name, href: `/sales/${o.id}` }))),
    run(async () => (await (await import("@modules/purchase/service")).listPurchaseOrders(s, { q: term, pageSize: 5 })).rows.map((o) => ({ group: "Purchase orders", label: o.number, hint: o.supplier_name, href: `/purchase/${o.id}` }))),
  ]);
  return out;
}
