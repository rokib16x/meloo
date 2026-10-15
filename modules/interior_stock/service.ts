import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { getRow } from "@/platform/data/crud";
import { check, quantity, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { issueStockTx, mapStockError } from "../inventory/service";
import type { Project } from "../interior/service";

/** Issue materials from a stock location to a project. The ledger books the cost (Dr cost of goods, Cr stock) tagged with the project. */
export async function issueToProject(ctx: Ctx, input: { projectId: string; productId: string; fromLocationId: string; qty: string }): Promise<{ moves: number }> {
  const d = check(z.object({ projectId: uuid("Choose the project."), productId: uuid("Choose the material."), fromLocationId: uuid("Choose where it comes from."), qty: quantity }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await getRow<Project>(tx, ctx, catalogue, "interior.project", d.projectId);
    await assertCanActAt(tx, ctx, catalogue, "interior.cost", "create", p.outlet_id);
    if (!["active", "handover"].includes(p.status)) throw new UserError("Materials can be issued to an active project.");
    const moves = await issueStockTx(tx, ctx, { productId: d.productId, fromLocationId: d.fromLocationId, qty: d.qty, refType: "int_project", refId: p.id, note: `${p.number} ${p.name}` });
    return { moves: moves.length };
  }).catch(mapStockError);
}
