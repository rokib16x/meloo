import { recordOpen } from "@modules/marketing/service";

export const dynamic = "force-dynamic";

// A one-pixel transparent GIF. Mail here is plain text, so this is only used by clients that render the link as an image.
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  await recordOpen(token.replace(/\.gif$/, ""));
  return new Response(new Uint8Array(PIXEL), { headers: { "content-type": "image/gif", "cache-control": "no-store" } });
}
