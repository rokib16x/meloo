import { downloadSharedDocument } from "@modules/documents/share";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

/** The file behind a share link. Always sent as a download, never opened in the page, with the type we checked when it was uploaded. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const v = await rateLimit(rateKey("doc-share", addressFrom(req.headers)), { limit: 60, windowSec: 60 });
  if (!v.ok) return new Response(null, { status: 429, headers: { "retry-after": String(v.retryAfterSec) } });
  const f = await downloadSharedDocument(token).catch(() => null);
  if (!f) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(f.data.length),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
    },
  });
}
