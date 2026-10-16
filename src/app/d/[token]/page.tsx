import { notFound } from "next/navigation";
import { viewSharedDocument } from "@modules/documents/share";
import { getT } from "@/i18n/server";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

export default async function SharedDocumentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("doc-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const d = await viewSharedDocument(token).catch(() => null);
  if (!d) notFound();
  const kb = d.size_bytes < 1024 * 1024 ? `${Math.max(1, Math.round(d.size_bytes / 1024))} KB` : `${(d.size_bytes / 1024 / 1024).toFixed(1)} MB`;
  return (
    <main style={{ maxWidth: 560 }}>
      <h1>{d.name}</h1>
      <p className="lead">{t("Shared with you by {company}", { company: d.company })}</p>
      <div className="card">
        <p>{d.file_name} · {kb}</p>
        <a className="btn" href={`/api/share/${token}`}>{t("Download")}</a>
      </div>
    </main>
  );
}
