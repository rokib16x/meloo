import { notFound, redirect } from "next/navigation";
import { resolveLink } from "@modules/appointments/service";
import { findTenantId } from "@/platform/tenants";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

/** A shared link: opens the kind's booking page with its person preselected, carrying the code so the booking is counted on the link. */
export default async function SharedLink({ params }: { params: Promise<{ company: string; code: string }> }) {
  const { company, code } = await params;
  const v = await rateLimit(rateKey("book-view", await clientAddress()), { limit: 120, windowSec: 60 });
  if (!v.ok || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(company)) notFound();
  const to = await resolveLink(await findTenantId(company), code);
  if (!to) notFound();
  redirect(`/book/${company}/${to.slug}?${new URLSearchParams({ l: code, ...(to.staffId ? { with: to.staffId } : {}) })}`);
}
