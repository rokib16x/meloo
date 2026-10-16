import { notFound } from "next/navigation";
import { viewUnsubscribe } from "@modules/marketing/service";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { unsubscribeAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("unsub-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const u = await viewUnsubscribe(token).catch(() => null);
  if (!u) notFound();
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{t("Unsubscribe")}</h1>
      <p className="lead">{u.email} · {u.list}</p>
      {u.already ? <p className="badge ok msg">{t("You are unsubscribed. No more emails from this list.")}</p> : (
        <div className="card"><Form action={unsubscribeAction} submit={t("Stop sending me these emails")}><input type="hidden" name="token" value={token} /></Form></div>
      )}
    </main>
  );
}
