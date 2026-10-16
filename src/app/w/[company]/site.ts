import { notFound } from "next/navigation";
import { publicSite } from "@modules/website/service";
import { findTenantId } from "@/platform/tenants";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** The live site for the company named in the address, or a plain "not found" for a wrong name or a site that is switched off. */
export async function loadSite(company: string) {
  const v = await rateLimit(rateKey("site-view", await clientAddress()), { limit: 120, windowSec: 60 });
  if (!v.ok || !SLUG.test(company)) notFound();
  const id = await findTenantId(company);
  const site = await publicSite(id);
  if (!site) notFound();
  return site;
}
