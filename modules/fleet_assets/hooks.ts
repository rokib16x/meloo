import { onEvent } from "@/platform/events";
import { settingsTx } from "../accounting/service";

interface VehicleCreated {
  vehicleId: string;
  regNo: string;
  name: string | null;
  purchaseCost: string;
  purchasedOn: string | null;
  tagValueId: string;
  outletId: string;
  dimensionId: string;
}

/** Default life for a van: 5 years, no scrap value. Change it on the asset. */
onEvent<VehicleCreated>("vehicle.created", "fleet_assets", async (tx, ctx, v) => {
  if (Number(v.purchaseCost) <= 0 || !v.purchasedOn) return;
  const s = await settingsTx(tx);
  if (!s.asset_vehicles || !s.accumulated_depreciation || !s.depreciation_expense) return;
  await tx.query(
    `INSERT INTO asset (tenant_id, outlet_id, name, category, cost, salvage, acquired_on, life_months, asset_account_id, accumulated_account_id, expense_account_id, tags, source_type, source_id, created_by)
     VALUES ($1,$2,$3,'vehicle',$4,0,$5,60,$6,$7,$8,$9,'vehicle',$10,$11)`,
    [ctx.tenantId, v.outletId, v.name ? `${v.regNo} · ${v.name}` : v.regNo, v.purchaseCost, v.purchasedOn, s.asset_vehicles, s.accumulated_depreciation, s.depreciation_expense, JSON.stringify({ [v.dimensionId]: v.tagValueId }), v.vehicleId, ctx.userId],
  );
});
