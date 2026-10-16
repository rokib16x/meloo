import { notFound } from "next/navigation";
import { viewRating } from "@modules/helpdesk/ratings";
import { getT } from "@/i18n/server";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { Form } from "../../ui/form";
import { rateAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function RatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("rate-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const r = await viewRating(token).catch(() => null);
  if (!r) notFound();
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{t("How did we do?")}</h1>
      <p className="lead">{t("{company} closed your request {number}: {subject}.", { company: r.company, number: r.number, subject: r.subject })}</p>
      {r.stars ? (
        <p className="badge ok msg" role="status">{t("You rated this {stars} out of 5. Thank you.", { stars: r.stars })}</p>
      ) : (
        <div className="card">
          <Form action={rateAction} submit={t("Send")}>
            <input type="hidden" name="token" value={token} />
            <fieldset className="rate-stars">
              <legend>{t("Your rating")}</legend>
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className="inline"><input type="radio" name="stars" value={n} required /> {n} ★</label>
              ))}
            </fieldset>
            <label>{t("Anything to add? (optional)")}<textarea name="comment" rows={3} maxLength={1000} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
