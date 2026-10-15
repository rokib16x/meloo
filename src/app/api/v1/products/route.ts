import { createProduct, listProducts, type ProductInput } from "@modules/catalog/service";
import { api, jsonBody } from "../util";

export const dynamic = "force-dynamic";
const SIZE = 100;

export const GET = (req: Request) =>
  api(req, async (s, page) => {
    const q = new URL(req.url).searchParams.get("q") ?? undefined;
    const { rows, total } = await listProducts(s, { q, page, pageSize: SIZE });
    return { page, pageSize: SIZE, total, data: rows };
  });

/** Create a product. Body fields as the product form: sku, name, uomId, and optionally barcode, kind, categoryId, salePrice, cost, tracking. */
export const POST = (req: Request) => api(req, async (s) => ({ data: await createProduct(s, (await jsonBody(req)) as unknown as ProductInput) }), { write: true, status: 201 });
