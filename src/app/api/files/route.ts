import { NextResponse } from "next/server";
import { catalogue } from "@modules/index";
import { currentSession } from "@/platform/auth/next";
import { attachFile, FileError, MAX_BYTES } from "@/platform/files/service";
import { ForbiddenError } from "@/platform/security/authorize";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

/** Same-site requests only. (The session cookie is SameSite=Lax, which already stops cross-site posts; this checks the browser's own word as well.) */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // not a browser form post
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const s = await currentSession();
  if (!s || s.mustChangePassword) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const v = await rateLimit(rateKey("upload", s.userId), { limit: 200, windowSec: 60 * 60 });
  if (!v.ok) return NextResponse.json({ error: "Too many uploads. Try again later." }, { status: 429 });
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES() + 1024 * 1024) return NextResponse.json({ error: `That file is too big. The limit is ${MAX_BYTES() / 1024 / 1024} MB.` }, { status: 413 });
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file." }, { status: 400 });
    const row = await attachFile(s, catalogue, { entity: String(form.get("entity") ?? ""), recordId: String(form.get("recordId") ?? ""), name: file.name, data: Buffer.from(await file.arrayBuffer()) });
    return NextResponse.json({ ok: true, file: row });
  } catch (e) {
    if (e instanceof FileError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "You don't have permission to attach files here." }, { status: 403 });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong. Nothing was saved." }, { status: 500 });
  }
}
