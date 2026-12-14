import { sign, unsign } from "@/platform/auth/secrets";
import type { Ctx } from "@/platform/security/authorize";
import { getOrder, publicReceipt } from "./service";

const DAYS = 30 * 24 * 3600 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A link to one receipt that works without signing in, for a QR code on the customer screen. Only someone who can see the order gets one. */
export async function receiptLink(ctx: Ctx, orderId: string): Promise<string> {
  await getOrder(ctx, orderId);
  return `/pos/r/${sign(`${ctx.tenantId}:${orderId}`, DAYS)}`;
}

export async function receiptFromToken(token: string) {
  const v = unsign(token);
  const [tenantId, orderId] = (v ?? "").split(":");
  if (!tenantId || !orderId || !UUID.test(tenantId) || !UUID.test(orderId)) return null;
  return publicReceipt(tenantId, orderId);
}
