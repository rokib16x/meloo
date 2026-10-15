import { listParties } from "@modules/contacts/service";
import { api } from "../util";

export const dynamic = "force-dynamic";
const SIZE = 100;

export const GET = (req: Request) =>
  api(req, async (s, page) => {
    const sp = new URL(req.url).searchParams;
    const role = sp.get("role");
    const { rows, total } = await listParties(s, { q: sp.get("q") ?? undefined, role: role === "customer" || role === "supplier" ? role : undefined, page, pageSize: SIZE });
    return { page, pageSize: SIZE, total, data: rows };
  });
