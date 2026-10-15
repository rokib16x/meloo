import { stockReport } from "@modules/inventory/service";
import { api } from "../util";

export const dynamic = "force-dynamic";

export const GET = (req: Request) =>
  api(req, async (s) => ({ data: await stockReport(s, { q: new URL(req.url).searchParams.get("q") ?? undefined }) }));
