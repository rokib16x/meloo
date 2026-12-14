import { headers } from "next/headers";
import { findTenantSlug } from "@/platform/tenants";

/** The public booking address of a kind: <site>/book/<company>/<slug>. */
export async function bookingBase(tenantId: string): Promise<string> {
  const h = await headers();
  const site = process.env.MELOO_BASE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3001"}`;
  return `${site}/book/${(await findTenantSlug(tenantId)) ?? ""}`;
}
