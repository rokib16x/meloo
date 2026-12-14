import { notFound } from "next/navigation";
import { viewRating } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { Form } from "../../../ui/form";
import { rateAction } from "./actions";

export const dynamic = "force-dynamic";

/** The page the rating email links to: one to five stars and an optional comment. Rating again replaces the earlier one. */
export default async function RatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("book-token", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const r = await viewRating(token).catch(() => null);
  if (!r) notFound();
  const labels = [t("Poor"), t("Fair"), t("Good"), t("Very good"), t("Excellent")];
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{t("How was your appointment?")}</h1>
      <div className="card">
        <p><b>{r.type_name}</b> · {r.company}</p>
        <p className="muted">{r.local} ({r.timezone})</p>
        <Form action={rateAction} submit={r.rating ? t("Update my rating") : t("Send my rating")}>
          <input type="hidden" name="token" value={token} />
          <fieldset><legend>{t("Your rating")}</legend>
            {[5, 4, 3, 2, 1].map((n) => <label key={n} className="inline"><input type="radio" name="rating" value={n} required defaultChecked={r.rating === n} /> {"★".repeat(n)} {labels[n - 1]}</label>)}
          </fieldset>
          <label>{t("Anything to add? (optional)")}<textarea name="note" rows={3} maxLength={1000} defaultValue={r.rating_note ?? ""} /></label>
        </Form>
      </div>
    </main>
  );
}
