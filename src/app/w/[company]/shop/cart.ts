"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { placeOrder, priceCart, publicShop, type CartLine } from "@modules/shop/service";
import { UserError } from "@/platform/errors";
import { getT } from "@/i18n/server";
import { findTenantId } from "@/platform/tenants";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import type { Result } from "../../../ui/result";

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const name = (company: string) => `cart_${company}`;

/** The cart lives in the visitor's own browser cookie as [{ p: product, q: quantity }]. It is only a list of wishes: prices always come from the database. */
export async function readCart(company: string): Promise<CartLine[]> {
  try {
    const raw = (await cookies()).get(name(company))?.value;
    if (!raw) return [];
    const list = JSON.parse(raw) as { p?: string; q?: number }[];
    return list.filter((x) => typeof x.p === "string" && UUID.test(x.p) && Number.isFinite(x.q)).slice(0, 40).map((x) => ({ productId: x.p!, qty: Math.min(Math.max(Math.trunc(x.q!), 1), 1000) }));
  } catch {
    return [];
  }
}

async function writeCart(company: string, cart: CartLine[]): Promise<void> {
  (await cookies()).set(name(company), JSON.stringify(cart.map((c) => ({ p: c.productId, q: c.qty }))), { path: "/", maxAge: 60 * 60 * 24 * 14, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
}

async function tenantFor(company: string): Promise<string> {
  if (!SLUG.test(company)) throw new UserError("This shop isn't available.");
  const id = await findTenantId(company);
  if (!id || !(await publicShop(id))) throw new UserError("This shop isn't available.");
  return id;
}

export async function addToCartAction(f: FormData): Promise<void> {
  const company = String(f.get("company") ?? "");
  await tenantFor(company).catch(() => redirect("/"));
  const productId = String(f.get("productId") ?? "");
  const qty = Math.min(Math.max(Math.trunc(Number(f.get("qty") ?? 1)) || 1, 1), 1000);
  if (UUID.test(productId)) {
    const cart = await readCart(company);
    const same = cart.find((c) => c.productId === productId);
    if (same) same.qty = Math.min(same.qty + qty, 1000);
    else if (cart.length < 40) cart.push({ productId, qty });
    await writeCart(company, cart);
  }
  redirect(`/w/${company}/shop/cart`);
}

export async function setQtyAction(f: FormData): Promise<void> {
  const company = String(f.get("company") ?? "");
  const productId = String(f.get("productId") ?? "");
  const qty = Math.trunc(Number(f.get("qty") ?? 0));
  const cart = (await readCart(company)).flatMap((c) => (c.productId === productId ? (qty > 0 ? [{ ...c, qty: Math.min(qty, 1000) }] : []) : [c]));
  await writeCart(company, cart);
  redirect(`/w/${company}/shop/cart`);
}

export async function checkoutAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const h = await headers();
  const v = await rateLimit(rateKey("shop-checkout", addressFrom(h)), { limit: 6, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many attempts from here. Try again later.") };
  // A hidden field real visitors leave empty: a robot that fills in everything is quietly turned away.
  if (String(f.get("website") ?? "") !== "") return { ok: false, message: t("Something went wrong. Nothing was changed.") };
  const company = String(f.get("company") ?? "");
  let tenantId: string;
  try {
    tenantId = await tenantFor(company);
  } catch {
    return { ok: false, message: t("This shop isn't available.") };
  }
  let placed;
  try {
    placed = await placeOrder(tenantId, await readCart(company), { name: String(f.get("name") ?? ""), email: String(f.get("email") ?? ""), phone: String(f.get("phone") ?? ""), address: String(f.get("address") ?? ""), note: String(f.get("note") ?? ""), pay: String(f.get("pay") ?? "") as "online" });
  } catch (e) {
    return { ok: false, message: e instanceof UserError ? e.message : t("Something went wrong. Nothing was changed.") };
  }
  await writeCart(company, []);
  if (placed.payToken) redirect(`/pay/${placed.payToken}`);
  redirect(`/w/${company}/shop/done?o=${encodeURIComponent(placed.orderNumber)}${placed.message ? `&m=${encodeURIComponent(placed.message)}` : ""}`);
}

export async function cartTotals(company: string) {
  const id = await findTenantId(company);
  if (!id) return null;
  return priceCart(id, await readCart(company));
}
