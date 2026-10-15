import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { userCan } from "../../ui/can";
import { OrderForm } from "../order-form";

export const dynamic = "force-dynamic";

export default async function NewQuote() {
  const s = await requireSession();
  if (!(await userCan(s, "sales.order", "create"))) notFound();
  const [{ rows: customers }, { rows: products }, outlets, canDiscount] = await Promise.all([
    listParties(s, { role: "customer", pageSize: 200 }),
    listProducts(s, { pageSize: 500 }),
    outletChoices(s, catalogue, "sales.order", "create"),
    userCan(s, "sales.order", "discount"),
  ]);
  return (
    <main style={{ maxWidth: 900 }}>
      <p><Link href="/sales">← Quotes and orders</Link></p>
      <h1>New quote</h1>
      {customers.length === 0 ? <p className="note">Add a customer in Contacts first.</p> : (
        <div className="card"><OrderForm customers={customers} products={products} outlets={outlets} canDiscount={canDiscount} /></div>
      )}
    </main>
  );
}
