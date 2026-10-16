import { notFound } from "next/navigation";
import { viewPayLink } from "@modules/payments_online/service";
import { getT } from "@/i18n/server";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { payAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function PayPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string; cancelled?: string; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const t = await getT();
  const v = await rateLimit(rateKey("pay-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const r = await viewPayLink(token).catch(() => null);
  if (!r) notFound();
  const paid = Number(r.residual) <= 0;
  const cur = r.currency ? `${r.currency} ` : "";
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{t("Invoice {number}", { number: r.number })}</h1>
      <p className="lead">{t("{company} invoiced {name}.", { company: r.company, name: r.party_name })}</p>
      <div className="card">
        <p>{t("Invoice total")}: <b>{cur}{r.total}</b></p>
        <p>{t("Still to pay")}: <b>{cur}{r.residual}</b></p>
        <p className="muted">{t("due {date}", { date: r.due_date })}</p>
      </div>
      {sp.paid && !paid && <p className="badge info msg" role="status">{t("Thank you. We are waiting for the payment service to confirm. This page updates when it does.")}</p>}
      {sp.cancelled && !paid && <p className="badge bad msg" role="status">{t("The payment was cancelled. You have not been charged.")}</p>}
      {sp.error && <p className="badge bad msg" role="alert">{sp.error}</p>}
      {paid ? (
        <p className="badge ok msg" role="status">{t("This invoice is paid. Thank you.")}</p>
      ) : r.providers.length === 0 ? (
        <p className="muted">{t("Online payment isn't switched on for this company. Please pay another way.")}</p>
      ) : (
        <div className="card">
          <h3>{t("Pay now")}</h3>
          {r.providers.map((p) => (
            <form action={payAction} key={p.code} style={{ marginBottom: 8 }}>
              <input type="hidden" name="token" value={token} /><input type="hidden" name="provider" value={p.code} />
              <button className="btn" type="submit" style={{ width: "100%" }}>{t("Pay {amount} with {service}", { amount: `${cur}${r.residual}`, service: p.label })}</button>
            </form>
          ))}
        </div>
      )}
    </main>
  );
}
