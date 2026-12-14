import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { activeSlides } from "@modules/pos/display";
import { DisplayBoard } from "./board";

export const dynamic = "force-dynamic";

/** The screen the customer faces: what is being rung up, the total, and a thank-you. Open it in a second window on the other monitor. */
export default async function CustomerDisplay() {
  const s = await requireSession();
  const company = await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT name FROM tenant")).rows[0]?.name as string);
  const slides = await activeSlides(s.tenantId).catch(() => []);
  return <DisplayBoard company={company} slides={slides} />;
}
