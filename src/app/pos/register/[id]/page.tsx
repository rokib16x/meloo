import Link from "next/link";
import { redirect } from "next/navigation";
import { listProducts } from "@modules/catalog/service";
import { menuProductIds } from "@modules/chain/service";
import { withTenant } from "@/platform/db/tx";
import { listParties } from "@modules/contacts/service";
import { listMedicines } from "@modules/pharmacy/service";
import { listRegisters, openSessionFor } from "@modules/pos/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../../ui/can";
import { Terminal } from "./terminal";

export const dynamic = "force-dynamic";

export default async function RegisterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const reg = (await orNotFound(listRegisters(s))).find((r) => r.id === id);
  if (!reg) redirect("/pos");
  const shift = await orNotFound(openSessionFor(s, id));
  if (!shift) redirect("/pos");
  const products = (await orNotFound(listProducts(s, { pageSize: 500 }))).rows;
  // An outlet on a central menu sells only what is on it (the till refuses the rest anyway).
  const menuIds = await withTenant(s.tenantId, (tx) => menuProductIds(tx, shift.outlet_id));
  const canDiscount = await userCan(s, "pos.order", "discount");
  // Optional packs: customers for price lists and prescriptions, medicine schedules. Missing permission or pack just means none.
  const customers = (await listParties(s, { pageSize: 200 }).catch(() => ({ rows: [] as { id: string; name: string; is_customer: boolean }[] }))).rows.filter((c) => c.is_customer);
  const schedule = new Map((await listMedicines(s).catch(() => [])).map((m) => [m.product_id, m.schedule]));
  const vouchers = await withTenant(s.tenantId, async (tx) => !!(await tx.query("SELECT 1 FROM module_state WHERE module = 'retail_pos' AND state = 'installed'")).rowCount);
  return (
    <main>
      <nav className="crumbs"><Link href="/pos">← {t("Registers")}</Link></nav>
      <h1>{reg.name} <span className="badge ok">{shift.number}</span> <Link className="btn ghost small" href={`/pos/shifts/${shift.id}`}>{t("Shift and closing")}</Link></h1>
      <Terminal sessionId={shift.id} outletId={shift.outlet_id} customers={customers.map((c) => ({ id: c.id, name: c.name }))} taxRate={reg.default_tax_rate.replace(/\.?0+$/, "") || "0"} canDiscount={canDiscount} vouchers={vouchers} products={products.filter((p) => !menuIds || menuIds.includes(p.id)).map((p) => ({ id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, price: p.sale_price, kind: p.kind, tracking: p.tracking, schedule: schedule.get(p.id) ?? "otc" }))} />
    </main>
  );
}
