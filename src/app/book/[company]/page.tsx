import Link from "next/link";
import { notFound } from "next/navigation";
import { publicTypes } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { findTenantId } from "@/platform/tenants";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

/** Every published kind of a company on one page: the address to put on a website or a card. */
export default async function CompanyBooking({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const v = await rateLimit(rateKey("book-view", await clientAddress()), { limit: 120, windowSec: 60 });
  if (!v.ok || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(company)) notFound();
  const list = await publicTypes(await findTenantId(company));
  if (!list) notFound();
  const t = await getT();
  return (
    <main style={{ maxWidth: 620 }}>
      <h1>{t("Book with {company}", { company: list.company })}</h1>
      {list.types.length === 0 ? <p className="muted">{t("There are no times open for booking right now.")}</p> : (
        <div className="stack">
          {list.types.map((k) => (
            <Link key={k.slug} href={`/book/${company}/${k.slug}`} className="card" style={{ display: "block", textDecoration: "none", color: "inherit" }}>
              <b>{k.name}</b>
              <div className="muted small">{t("{minutes} minutes", { minutes: k.duration_minutes })}{k.location ? ` · ${k.location}` : ""}</div>
              {k.description && <p className="small" style={{ margin: "4px 0 0" }}>{k.description}</p>}
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
