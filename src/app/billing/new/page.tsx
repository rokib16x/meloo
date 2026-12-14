import Link from "next/link";
import { getCashRounding } from "@modules/billing/service";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions } from "@modules/accounting/service";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { activeCurrencies } from "@modules/accounting/currency";
import { listSalespeople, listTaxes, listTerms } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { userCan } from "../../ui/can";
import { InvoiceForm } from "../invoice-form";

export const dynamic = "force-dynamic";

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const sp = await searchParams;
  const kind = sp.kind === "in_bill" ? "in_bill" : "out_invoice";
  const s = await requireSession();
  const t = await getT();
  const roundingStep = await getCashRounding(s).catch(() => null);
  if (!(await userCan(s, "billing.invoice", "create"))) notFound();
  const [{ rows: parties }, { rows: products }, outlets, dimensions] = await Promise.all([
    listParties(s, { role: kind === "in_bill" ? "supplier" : "customer", pageSize: 300 }),
    listProducts(s, { pageSize: 500 }),
    outletChoices(s, catalogue, "billing.invoice", "create"),
    listDimensions(s).catch(() => []),
  ]);
  const [taxes, terms, currencies, people] = await Promise.all([listTaxes(s, { forKind: kind === "in_bill" ? "purchase" : "sales" }).catch(() => []), listTerms(s).catch(() => []), activeCurrencies(s).catch(() => []), listSalespeople(s).catch(() => [])]);
  return (
    <main>
      <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href={`/billing?type=${kind === "in_bill" ? "supplier" : "customer"}`}>← {t("Back")}</Link></nav>
      <h1>{kind === "in_bill" ? t("New supplier bill") : t("New customer invoice")}</h1>
      <div className="card"><InvoiceForm kind={kind} parties={parties} products={products} outlets={outlets} dimensions={dimensions} taxes={taxes} terms={terms} currencies={currencies} people={people} me={s.userId} rounding={!!roundingStep} /></div>
    </main>
  );
}
