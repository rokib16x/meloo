import { stockReport } from "../inventory/service";
import type { Ctx } from "@/platform/security/authorize";

export interface Batch { lotId: string | null; code: string | null; expiry: string | null; qty: string; daysLeft: number | null; expired: boolean }

/** The batches on the shelf at an outlet for one product, soonest expiry first, with how long each has left. Expired ones are listed but can't be sold. */
export async function batchesFor(ctx: Ctx, outletId: string, productId: string): Promise<Batch[]> {
  const rows = await stockReport(ctx, { productId });
  const today = new Date(new Date().toISOString().slice(0, 10)).getTime();
  return rows
    .filter((r) => r.outlet_id === outletId && r.owner_name === null && Number(r.qty) > 0)
    .map((r) => {
      const days = r.expiry_date ? Math.round((new Date(r.expiry_date).getTime() - today) / 86400000) : null;
      return { lotId: r.lot_id, code: r.lot_code, expiry: r.expiry_date, qty: r.qty, daysLeft: days, expired: days !== null && days < 0 };
    })
    .sort((a, b) => (a.expiry ?? "9999").localeCompare(b.expiry ?? "9999"));
}
