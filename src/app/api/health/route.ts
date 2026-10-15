import { appPool } from "@/platform/db/pool";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await appPool().query("SELECT 1");
    return Response.json({ ok: true, db: "up" });
  } catch {
    return Response.json({ ok: false, db: "down" }, { status: 503 });
  }
}
