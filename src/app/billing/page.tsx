import Link from "next/link";
import { invoiceSummary, listInvoices, type Invoice, type InvoiceGroup, type InvoiceKind, type InvoiceListRow, type InvoiceSearch, type PayState } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { dateRange, filterValues, parseSearch, termValues, type SearchSpec } from "../ui/kit/search";
import { groupDigits } from "../ui/format";
import { AllCheck, RowCheck, Selectable } from "../ui/kit/list-selection";
import { postInvoicesBulk, sendInvoicesBulk } from "./actions";

export const dynamic = "force-dynamic";

const PAGE = 25;
const STATUSES: Invoice["status"][] = ["draft", "posted", "cancelled"];
const PAY = ["unpaid", "partial", "paid", "overdue"] as const;

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const KIND: Record<InvoiceKind, string> = { out_invoice: t("Invoice"), out_refund: t("Credit note"), in_bill: t("Bill"), in_refund: t("Debit note") };
  const PAY_LABEL: Record<PayState, string> = { draft: t("Draft"), not_paid: t("Not paid"), partial: t("Partially paid"), paid: t("Paid"), credit: t("Credit left"), cancelled: t("Cancelled") };
  const supplier = sp.type === "supplier";
  const base = `/billing?type=${supplier ? "supplier" : "customer"}`;
  const [docKind, refundKind]: [InvoiceKind, InvoiceKind] = supplier ? ["in_bill", "in_refund"] : ["out_invoice", "out_refund"];
  const spec: SearchSpec = {
    filters: [
      { key: "status:draft", label: t("Draft"), group: "status" },
      { key: "status:posted", label: t("Posted"), group: "status" },
      { key: "status:cancelled", label: t("Cancelled"), group: "status" },
      ...(supplier ? [] : [{ key: "sent:no", label: t("Not sent"), group: "sent" }]),
      { key: `kind:${docKind}`, label: supplier ? t("Bills") : t("Invoices"), group: "kind" },
      { key: `kind:${refundKind}`, label: supplier ? t("Debit notes") : t("Credit notes"), group: "kind" },
      { key: "pay:unpaid", label: t("To pay"), group: "pay" },
      { key: "pay:partial", label: t("Partially paid"), group: "pay" },
      { key: "pay:paid", label: t("Paid"), group: "pay" },
      { key: "pay:overdue", label: t("Overdue"), group: "pay" },
    ],
    groupBy: [
      { key: "pay_state", label: t("Payment status") },
      { key: "partner", label: supplier ? t("Supplier") : t("Customer") },
      ...(supplier ? [] : [{ key: "salesperson", label: t("Salesperson") }]),
      { key: "invoice_month", label: supplier ? t("Bill date") : t("Invoice date") },
      { key: "due_month", label: t("Due date") },
    ],
    fields: [
      { key: "number", label: t("Number") },
      { key: "partner", label: supplier ? t("Supplier") : t("Customer") },
      { key: "reference", label: t("Reference") },
      ...(supplier ? [] : [{ key: "salesperson", label: t("Salesperson") }]),
    ],
    dates: [{ key: "invoice_date", label: supplier ? t("Bill date") : t("Invoice date") }, { key: "due_date", label: t("Due date") }],
    views: ["list", "graph"],
  };
  // Old links (?status=draft, ?unpaid=1) still land on the same list.
  const legacy = [
    ...(typeof sp.status === "string" && (STATUSES as string[]).includes(sp.status) ? [`status:${sp.status}`] : []),
    ...(sp.unpaid === "1" ? ["pay:unpaid"] : []),
  ];
  const state = parseSearch(spec, { ...sp, f: [typeof sp.f === "string" ? sp.f : "", ...legacy].filter(Boolean).join(",") });
  const statuses = filterValues(state, "status").filter((x): x is Invoice["status"] => (STATUSES as string[]).includes(x));
  const kinds = filterValues(state, "kind").filter((k): k is InvoiceKind => k === docKind || k === refundKind);
  const pay = filterValues(state, "pay").filter((x): x is (typeof PAY)[number] => (PAY as readonly string[]).includes(x));
  const search: InvoiceSearch = {
    kinds: kinds.length ? kinds : [docKind, refundKind], statuses, q: state.q, pay, notSent: filterValues(state, "sent").includes("no"),
    number: termValues(state, "number"), partner: termValues(state, "partner"), reference: termValues(state, "reference"), salesperson: termValues(state, "salesperson"),
    invoiceDate: dateRange(state, "invoice_date"), dueDate: dateRange(state, "due_date"),
  };
  const groupBy = (state.view === "graph" && !state.groupBy ? "pay_state" : state.groupBy) as InvoiceGroup | "";
  const [{ rows, total }, [sums], groups] = await Promise.all([
    state.view === "list" ? orNotFound(listInvoices(s, { ...search, page: state.page, pageSize: PAGE })) : Promise.resolve({ rows: [] as InvoiceListRow[], total: 0 }),
    orNotFound(invoiceSummary(s, search)),
    groupBy ? orNotFound(invoiceSummary(s, { ...search, groupBy })) : Promise.resolve([]),
  ]);
  const [canAdd, canPost, canSend] = await Promise.all([userCan(s, "billing.invoice", "create"), userCan(s, "billing.invoice", "post"), userCan(s, "billing.invoice", "write")]);
  const today = new Date().toISOString().slice(0, 10);
  const nameOf = (k: string | null) => (k === null ? "—" : groupBy === "pay_state" ? PAY_LABEL[k as PayState] ?? k : k);
  const keyOf = (i: InvoiceListRow) => (groupBy === "pay_state" ? i.pay_state : groupBy === "partner" ? i.party_name : groupBy === "salesperson" ? (i.salesperson_name as string) : groupBy === "invoice_month" ? i.invoice_date.slice(0, 7) : i.due_date.slice(0, 7));
  const right = { textAlign: "right" } as const;
  const bulk = [
    ...(canPost ? [{ label: t("Post"), run: postInvoicesBulk }] : []),
    ...(canSend && !supplier ? [{ label: t("Send by email"), run: sendInvoicesBulk }] : []),
  ];

  const row = (i: InvoiceListRow) => {
    const late = i.status === "posted" && i.pay_state !== "credit" && Number(i.residual) > 0 && i.due_date < today;
    const tone = i.pay_state === "paid" ? "ok" : i.pay_state === "partial" ? "warn" : i.pay_state === "not_paid" ? (late ? "bad" : "info") : i.pay_state === "credit" ? "info" : i.pay_state === "draft" ? "" : "bad";
    const cur = i.currency ? `${i.currency} ` : "";
    return (
      <tr key={i.id} data-id={i.id}>
        <RowCheck id={i.id} />
        <td><Link href={`/billing/${i.id}`}>{i.number ?? t("Draft")}</Link>{i.kind === refundKind && <> <span className="muted">{KIND[i.kind]}</span></>}</td>
        <td>{i.party_name}</td>
        <td>{i.invoice_date}</td>
        <td style={late ? { color: "var(--bad)" } : undefined}>{i.status === "posted" && i.pay_state !== "paid" && i.pay_state !== "credit" ? i.due_date : ""}</td>
        <td className="num" style={right}>{cur}{groupDigits(i.subtotal)}</td>
        <td className="num" style={right}>{cur}{groupDigits(i.total)}</td>
        <td className="num" style={right}>{i.status === "posted" ? `${cur}${groupDigits(i.residual)}` : ""}</td>
        <td>
          <span className={`badge ${tone}`}>{late && i.pay_state === "not_paid" ? t("Overdue") : PAY_LABEL[i.pay_state]}</span>
          {!supplier && i.sent_at && <> <span className="muted" title={i.sent_at.slice(0, 16)}>{t("Sent")}</span></>}
        </td>
      </tr>
    );
  };

  return (
    <main>
      <ControlPanel
        crumbs={[{ label: supplier ? t("Bills") : t("Invoices") }]}
        actions={canAdd && <Link className="btn" href={`/billing/new?kind=${docKind}`}>{t("New")}</Link>}
        search={{ base, spec, state, placeholder: t("Search number, reference or name") }}
        pager={state.view === "list" ? { base, state, total, pageSize: PAGE } : undefined}
        views={{ base, spec, state }}
      />

      {state.view === "graph" && (
        <div className="card">
          <h3>{t("Total by {group}", { group: spec.groupBy.find((g) => g.key === groupBy)?.label.toLowerCase() ?? "" })}</h3>
          <div className="bars">
            {groups.map((x) => {
              const max = Math.max(...groups.map((y) => Math.abs(Number(y.total))), 1);
              return (
                <div className="brow" key={x.key ?? "-"}>
                  <span>{nameOf(x.key)}</span>
                  <span className="bar" style={{ width: `${(Math.abs(Number(x.total)) / max) * 100}%` }} />
                  <span className="num" style={right}>{groupDigits(x.total)} · {x.count}</span>
                </div>
              );
            })}
            {groups.length === 0 && <p className="muted">{t("Nothing matches.")}</p>}
          </div>
        </div>
      )}

      {state.view === "list" && (
        <Selectable ids={rows.map((i) => i.id)} actions={bulk}>
          <div className="scroll">
            <table className="data">
              <thead><tr><AllCheck /><th>{t("Number")}</th><th>{supplier ? t("Supplier") : t("Customer")}</th><th>{supplier ? t("Bill date") : t("Invoice date")}</th><th>{t("Due date")}</th><th style={right}>{t("Tax excluded")}</th><th style={right}>{t("Total")}</th><th style={right}>{t("Amount due")}</th><th>{t("Status")}</th></tr></thead>
              <tbody>
                {groupBy
                  ? [...new Set(rows.map(keyOf))].flatMap((k) => {
                      const sum = groups.find((x) => x.key === k);
                      return [
                        <tr className="ghead" key={`h-${k}`}>
                          <td /><td colSpan={4}>{nameOf(k)} ({sum?.count ?? rows.filter((i) => keyOf(i) === k).length})</td>
                          <td className="num" style={right}>{groupDigits(sum?.subtotal ?? "")}</td><td className="num" style={right}>{groupDigits(sum?.total ?? "")}</td><td className="num" style={right}>{groupDigits(sum?.residual ?? "")}</td><td />
                        </tr>,
                        ...rows.filter((i) => keyOf(i) === k).map(row),
                      ];
                    })
                  : rows.map(row)}
                {rows.length === 0 && <tr><td colSpan={9} className="muted">{t("Nothing matches.")}</td></tr>}
              </tbody>
              {sums && sums.count > 0 && (
                <tfoot>
                  <tr className="total">
                    <td /><td colSpan={4} className="muted">{t("{count} in total, in the company currency", { count: sums.count })}</td>
                    <td className="num" style={right}>{groupDigits(sums.subtotal)}</td><td className="num" style={right}>{groupDigits(sums.total)}</td><td className="num" style={right}>{groupDigits(sums.residual)}</td><td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Selectable>
      )}
    </main>
  );
}
