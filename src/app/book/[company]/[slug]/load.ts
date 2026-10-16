import { notFound } from "next/navigation";
import { publicType } from "@modules/appointments/service";
import { findTenantId } from "@/platform/tenants";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** The kind of appointment named in the address, with its company's id, or a plain "not found". */
export async function loadType(company: string, slug: string) {
  const v = await rateLimit(rateKey("book-view", await clientAddress()), { limit: 120, windowSec: 60 });
  if (!v.ok || !SLUG.test(company) || !SLUG.test(slug)) notFound();
  const tenantId = await findTenantId(company);
  const type = await publicType(tenantId, slug);
  if (!type || !tenantId) notFound();
  return { tenantId, type };
}
