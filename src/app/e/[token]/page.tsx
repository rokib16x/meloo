import { notFound } from "next/navigation";
import { viewPublicEvent } from "@modules/events/service";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { registerAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function PublicEventPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("event-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const e = await viewPublicEvent(token).catch(() => null);
  if (!e) notFound();
  return (
    <main style={{ maxWidth: 560 }}>
      <h1>{e.name}</h1>
      <p className="lead">{e.company} · {e.starts_at.slice(0, 16)}{e.location ? ` · ${e.location}` : ""}</p>
      {e.description && <p>{e.description}</p>}
      {e.spotsLeft === 0 ? <p className="badge bad msg">{t("Sorry, this event is full.")}</p> : (
        <div className="card">
          {e.spotsLeft !== null && <p className="muted">{t("{n} places left", { n: e.spotsLeft })}</p>}
          <Form action={registerAction} submit={t("Register")}>
            <input type="hidden" name="token" value={token} />
            <label>{t("Your name")}<input name="name" required maxLength={120} /></label>
            <label>{t("Email")}<input name="email" type="email" required maxLength={200} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
