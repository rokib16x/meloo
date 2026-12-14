import Link from "next/link";
import { invoiceAnalysis, type AnalysisDim, type AnalysisMeasure, type Invoice, type InvoiceKind } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { Pivot } from "@/app/ui/kit/pivot";
import { dateRange, filterValues, parseSearch, termValues, type SearchSpec } from "@/app/ui/kit/search";

export const dynamic = "force-dynamic";

const DIMS: AnalysisDim[] = ["partner", "product", "account", "month", "kind"];
const MEASURES: AnalysisMeasure[] = ["untaxed", "total", "qty"];

/** Invoice lines as a pivot: two of partner, product, account, month and kind, measured in untaxed amount, total or quantity. */
export default async function InvoiceAnalysisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const supplier = sp.type === "supplier";
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const DIM: Record<AnalysisDim, string> = { partner: supplier ? t("Supplier") : t("Customer"), product: t("Product"), account: t("Account"), month: t("Month"), kind: t("Type") };
  const MEASURE: Record<AnalysisMeasure, string> = { untaxed: t("Untaxed amount"), total: t("Total with tax"), qty: t("Quantity") };
  const KIND: Record<InvoiceKind, string> = { out_invoice: t("Invoice"), out_refund: t("Credit note"), in_bill: t("Bill"), in_refund: t("Debit note") };
  const spec: SearchSpec = {
    filters: [
      { key: "status:posted", label: t("Posted"), group: "status" },
      { key: "status:draft", label: t("Draft"), group: "status" },
      { key: "kind:main", label: supplier ? t("Bills") : t("Invoices"), group: "kind" },
      { key: "kind:refund", label: supplier ? t("Debit notes") : t("Credit notes"), group: "kind" },
    ],
    groupBy: DIMS.map((d) => ({ key: d, label: DIM[d] })),
    fields: [{ key: "partner", label: DIM.partner }],
    dates: [{ key: "invoice_date", label: supplier ? t("Bill date") : t("Invoice date") }],
    views: ["pivot"],
  };
  const cols = (DIMS as string[]).includes(one("cols")) ? (one("cols") as AnalysisDim) : "month";
  const measure = (MEASURES as string[]).includes(one("m")) ? (one("m") as AnalysisMeasure) : "untaxed";
  const base = `/billing/reports/analysis?type=${supplier ? "supplier" : "customer"}&cols=${cols}&m=${measure}`;
  // Posted documents unless the person picks otherwise, as accounts are read from what is in the books.
  const state = parseSearch(spec, { ...sp, f: typeof sp.f === "string" ? sp.f : "status:posted" });
  const rawRows = (state.groupBy || "partner") as AnalysisDim;
  const rows = rawRows === cols ? (cols === "partner" ? "product" : "partner") : rawRows;
  const kindsWanted = filterValues(state, "kind");
  const main: InvoiceKind = supplier ? "in_bill" : "out_invoice";
  const refund: InvoiceKind = supplier ? "in_refund" : "out_refund";
  const kinds = kindsWanted.length ? kindsWanted.map((k) => (k === "refund" ? refund : main)) : [main, refund];
  const cells = await orNotFound(
    invoiceAnalysis(s, {
      kinds,
      statuses: filterValues(state, "status").filter((x): x is Invoice["status"] => x === "posted" || x === "draft"),
      partner: termValues(state, "partner"),
      q: state.q,
      invoiceDate: dateRange(state, "invoice_date"),
      rows,
      cols,
      measure,
    }),
  );
  // Keep the search and only change the columns or the measure.
  const keep = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "cols" && k !== "m" && k !== "type") keep.set(k, v);
  const href = (c: AnalysisDim, m: AnalysisMeasure) => `/billing/reports/analysis?type=${supplier ? "supplier" : "customer"}&cols=${c}&m=${m}${keep.size ? `&${keep}` : ""}`;
  const nameOf = (axis: "row" | "col", k: string) => {
    const d = axis === "row" ? rows : cols;
    return d === "kind" ? KIND[k as InvoiceKind] ?? k : d === "product" && k === "—" ? t("No product") : k;
  };
  return (
    <main>
      <ControlPanel crumbs={[{ label: supplier ? t("Bill analysis") : t("Invoice analysis") }]} search={{ base, spec, state, placeholder: t("Search") }} />
      <div className="toolbar">
        <span className="muted">{t("Columns")}</span>
        <nav className="seg" aria-label={t("Columns")}>{DIMS.filter((d) => d !== rows).map((d) => <Link key={d} className={d === cols ? "on" : undefined} aria-current={d === cols ? "true" : undefined} href={href(d, measure)}>{DIM[d]}</Link>)}</nav>
        <span className="muted">{t("Measure")}</span>
        <nav className="seg" aria-label={t("Measure")}>{MEASURES.map((m) => <Link key={m} className={m === measure ? "on" : undefined} aria-current={m === measure ? "true" : undefined} href={href(cols, m)}>{MEASURE[m]}</Link>)}</nav>
        <Link href={`/billing/reports/analysis?type=${supplier ? "customer" : "supplier"}`}>{supplier ? t("Invoice analysis") : t("Bill analysis")}</Link>
      </div>
      <p className="muted">{measure === "qty" ? t("Quantities on the lines; credit notes count as negative.") : t("In the company currency; credit notes count as negative.")}</p>
      <Pivot cells={cells} rowLabel={DIM[rows]} colLabel={DIM[cols]} nameOf={nameOf} countLabel={t("{n} documents")} />
    </main>
  );
}
