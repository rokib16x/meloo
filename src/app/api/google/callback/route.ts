import { NextResponse } from "next/server";
import { connectWithCode } from "@modules/appointments/google";

export const dynamic = "force-dynamic";

const base = (req: Request) => process.env.MELOO_BASE_URL ?? new URL(req.url).origin;

/** Google sends the person back here with a code; the signed state says who started it. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const to = (r: string) => NextResponse.redirect(new URL(`/appointments/types?google=${r}`, base(req)));
  const code = q.get("code"), state = q.get("state");
  if (q.get("error") || !code || !state) return to("denied");
  try {
    await connectWithCode(state, code, `${base(req)}/api/google/callback`);
  } catch {
    return to("failed");
  }
  return to("ok");
}
