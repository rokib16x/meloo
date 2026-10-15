import { profitByTag } from "../accounting/service";
import { listAssets } from "../assets/service";
import { storageIncome } from "../coldstorage/service";
import { vanProfit } from "../fleet/service";
import { ForbiddenError, type Ctx } from "@/platform/security/authorize";

type Section<T> = { allowed: true; data: T } | { allowed: false };

async function section<T>(work: () => Promise<T>): Promise<Section<T>> {
  try {
    return { allowed: true, data: await work() };
  } catch (e) {
    if (e instanceof ForbiddenError) return { allowed: false };
    throw e;
  }
}

/** Everything the owner looks at: profit per business line and per van, cold storage billed per client per month, and the asset register. Each part shows only what the user may read. */
export async function coldchainReport(ctx: Ctx, f: { from: string; to: string }) {
  const [lines, vans, storage, assets] = await Promise.all([
    section(() => profitByTag(ctx, { dimensionKey: "business_line", ...f })),
    section(() => vanProfit(ctx, f)),
    section(() => storageIncome(ctx, f)),
    section(() => listAssets(ctx)),
  ]);
  return { lines, vans, storage, assets };
}
