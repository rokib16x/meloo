import { notFound } from "next/navigation";
import { viewForSigner } from "@modules/sign/service";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { declineAction, signAction } from "./actions";
import { SignaturePad } from "./signature-pad";

export const dynamic = "force-dynamic";

export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("sign-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const r = await viewForSigner(token).catch(() => null);
  if (!r) notFound();
  const open = r.request_status === "pending" && r.status === "pending";
  return (
    <main style={{ maxWidth: 620 }}>
      <h1>{r.title}</h1>
      <p className="lead">{t("{company} asks {name} to sign.", { company: r.company, name: r.signer_name })}</p>
      {r.message && <p>{r.message}</p>}
      <div className="card">
        <p>{r.document} · {r.file_name}</p>
        <a className="btn" href={`/api/sign/${token}`}>{t("Download and read")}</a>
        <p className="muted">{t("Fingerprint of this file (SHA-256):")} <code style={{ wordBreak: "break-all" }}>{r.file_sha256}</code></p>
      </div>
      {r.status === "signed" && <p className="badge ok msg">{t("You signed this on {date}.", { date: (r.signed_at ?? "").slice(0, 10) })}</p>}
      {r.status === "declined" && <p className="badge bad msg">{t("You declined to sign this.")}</p>}
      {r.request_status === "cancelled" && <p className="badge bad msg">{t("This request was cancelled.")}</p>}
      {open && (
        <>
          <div className="card"><Form action={signAction} submit={t("Sign")}>
            <input type="hidden" name="token" value={token} />
            <SignaturePad name="signature" />
            <label>{t("Type your full name")}<input name="typedName" required maxLength={120} autoComplete="name" /></label>
            <label className="inline"><input type="checkbox" name="agree" /> {t("I have read the document and I agree to sign it.")}</label>
          </Form></div>
          <details><summary>{t("I do not want to sign")}</summary>
            <div className="card"><Form action={declineAction} submit={t("Decline")}><input type="hidden" name="token" value={token} /><label>{t("Why? (optional)")}<textarea name="reason" rows={2} maxLength={500} /></label></Form></div>
          </details>
        </>
      )}
    </main>
  );
}
