import { handle } from "@/platform/api/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path: string[] }> };
const run = async (req: Request, c: Ctx) => handle(req, (await c.params).path);
export const GET = run;
export const POST = run;
export const PATCH = run;
export const DELETE = run;
