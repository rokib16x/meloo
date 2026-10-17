import { NextResponse } from "next/server";
import { authUrl, googleConfigured } from "@modules/appointments/google";
import { currentSession } from "@/platform/auth/next";

export const dynamic = "force-dynamic";

const base = (req: Request) => process.env.MELOO_BASE_URL ?? new URL(req.url).origin;

/** A signed-in person starts connecting their own Google Calendar. */
export async function GET(req: Request) {
  const s = await currentSession();
  if (!s) return NextResponse.redirect(new URL("/login", base(req)));
  if (!googleConfigured()) return NextResponse.redirect(new URL("/appointments/types?google=unset", base(req)));
  return NextResponse.redirect(authUrl(s, `${base(req)}/api/google/callback`));
}
