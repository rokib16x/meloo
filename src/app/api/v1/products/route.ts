import { listProducts } from "@modules/catalog/service";
import { api } from "../util";

export const dynamic = "force-dynamic";
const SIZE = 100;

export const GET = (req: Request) =>
  api(req, async (s, page) => {
    const q = new URL(req.url).searchParams.get("q") ?? undefined;
    const { rows, total } = await listProducts(s, { q, page, pageSize: SIZE });
    return { page, pageSize: SIZE, total, data: rows };
  });
