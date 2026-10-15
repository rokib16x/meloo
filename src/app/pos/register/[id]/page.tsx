import Link from "next/link";
import { redirect } from "next/navigation";
import { listProducts } from "@modules/catalog/service";
import { listRegisters, openSessionFor } from "@modules/pos/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../../ui/can";
import { Terminal } from "./terminal";

export const dynamic = "force-dynamic";

export default async function RegisterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const reg = (await orNotFound(listRegisters(s))).find((r) => r.id === id);
  if (!reg) redirect("/pos");
  const shift = await orNotFound(openSessionFor(s, id));
  if (!shift) redirect("/pos");
  const products = (await orNotFound(listProducts(s, { pageSize: 500 }))).rows;
  const canDiscount = await userCan(s, "pos.order", "discount");
  return (
    <main>
      <nav className="crumbs"><Link href="/pos">← Registers</Link></nav>
      <h1>{reg.name} <span className="badge ok">{shift.number}</span> <Link className="btn ghost small" href={`/pos/shifts/${shift.id}`}>Shift and closing</Link></h1>
      <Terminal sessionId={shift.id} taxRate={reg.default_tax_rate.replace(/\.?0+$/, "") || "0"} canDiscount={canDiscount} products={products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, price: p.sale_price, kind: p.kind }))} />
    </main>
  );
}
