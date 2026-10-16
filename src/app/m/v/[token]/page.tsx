import { notFound } from "next/navigation";
import { viewMessage } from "@modules/marketing/service";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

export default async function ReadOnlinePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await rateLimit(rateKey("mail-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const m = await viewMessage(token).catch(() => null);
  if (!m) notFound();
  return (
    <main style={{ maxWidth: 620 }}>
      <h1>{m.subject}</h1>
      <div className="card"><pre style={{ whiteSpace: "pre-wrap", font: "inherit", margin: 0 }}>{m.body}</pre></div>
    </main>
  );
}
