import { NextResponse } from "next/server";
import { currentSession } from "@/platform/auth/next";
import type { SessionUser } from "@/platform/auth/session";
import { ForbiddenError } from "@/platform/security/authorize";
import { toCsv } from "@/platform/csv";

/** Run an export as the signed-in person; anything they may not read answers like a missing page. */
export async function csvResponse(name: string, build: (s: SessionUser) => Promise<{ header: string[]; rows: unknown[][] }>): Promise<Response> {
  const s = await currentSession();
  if (!s || s.mustChangePassword) return new NextResponse(null, { status: 401 });
  try {
    const { header, rows } = await build(s);
    return new NextResponse(toCsv(header, rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof ForbiddenError) return new NextResponse(null, { status: 404 });
    console.error(e);
    return new NextResponse(null, { status: 500 });
  }
}
