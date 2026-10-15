import { NextResponse } from "next/server";
import { catalogue } from "@modules/index";
import { currentSession } from "@/platform/auth/next";
import { FileError, readFile, removeFile } from "@/platform/files/service";
import { ForbiddenError } from "@/platform/security/authorize";
import { sameOrigin } from "../route";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const s = await currentSession();
  if (!s || s.mustChangePassword) return new NextResponse(null, { status: 401 });
  if (!UUID.test(id)) return new NextResponse(null, { status: 404 });
  try {
    const f = await readFile(s, catalogue, id);
    // Served as the type we verified, never sniffed, in a sandbox: an uploaded file can't run anything in the page's origin.
    return new NextResponse(new Uint8Array(f.data), {
      headers: {
        "Content-Type": f.mime,
        "Content-Length": String(f.data.length),
        "Content-Disposition": `${f.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    // The same answer whether the file is missing or not yours: don't reveal which ids exist.
    if (e instanceof FileError || e instanceof ForbiddenError) return new NextResponse(null, { status: 404 });
    console.error(e);
    return new NextResponse(null, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { id } = await params;
  const s = await currentSession();
  if (!s || s.mustChangePassword) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    await removeFile(s, catalogue, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "You don't have permission to remove files here." }, { status: 403 });
    if (e instanceof FileError) return NextResponse.json({ error: e.message }, { status: 404 });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
