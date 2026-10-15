import { createProduct, listUnits, type Product } from "../../../modules/catalog/service";
import { listLocations, receiveStock } from "../../../modules/inventory/service";
import { withTenant } from "@/platform/db/tx";
import { rootOutletId } from "@/platform/org/outlets";
import type { Ctx } from "@/platform/security/authorize";

export const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

export async function rootOutlet(ctx: Ctx): Promise<string> {
  return withTenant(ctx.tenantId, rootOutletId);
}

/** Units by name; falls back to the first unit so a missing "kg" never stops the demo. */
export async function units(ctx: Ctx): Promise<(n: string) => string> {
  const list = (await listUnits(ctx)).units;
  return (n) => (list.find((u) => u.name === n) ?? list[0]!).id;
}

type NewProduct = Parameters<typeof createProduct>[1];
export async function product(ctx: Ctx, p: Omit<NewProduct, "uomId"> & { uom?: string }, u: (n: string) => string): Promise<Product> {
  const { uom, ...rest } = p;
  return createProduct(ctx, { ...rest, uomId: u(uom ?? "pcs") } as NewProduct);
}

/** Put stock on the main shelf (the head-office stock location every company has once Inventory is on). */
export async function stock(ctx: Ctx, lines: { productId: string; qty: string; cost: string; lot?: string; expiryInDays?: number }[]): Promise<void> {
  const main = (await listLocations(ctx)).find((l) => l.name === "Main stock");
  if (!main) return;
  for (const l of lines) await receiveStock(ctx, { productId: l.productId, toLocationId: main.id, qty: l.qty, unitCost: l.cost, ...(l.lot ? { lotCode: l.lot, expiryDate: day(l.expiryInDays ?? 180) } : {}) });
}
