import { notFound } from "next/navigation";
import { readDisplay } from "@modules/pos/display";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { DisplayBoard } from "../../display/board";

export const dynamic = "force-dynamic";

/** The customer screen on its own device, opened from the till's QR code. No sign-in: the secret in the link is the key. */
export default async function LinkedDisplay({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await rateLimit(rateKey("pos-screen", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const d = await readDisplay(token).catch(() => null);
  if (!d) notFound();
  return <DisplayBoard company={d.company} token={token} initial={d.state} slides={d.slides} />;
}
