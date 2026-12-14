import Link from "next/link";
import { listDraftPayments, listPayments, paymentSide, paymentSummary, type Payment, type PaymentGroup, type PaymentListRow, type PaymentSearch } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { RowMenu } from "@/app/ui/kit/dialogs";
import { dateRange, filterValues, parseSearch, termValues, type SearchSpec } from "@/app/ui/kit/search";
import { groupDigits } from "../../ui/format";
import { Form } from "../../ui/form";
import { deleteDraftPaymentAction, postDraftPaymentsAction } from "../actions";

export const dynamic = "force-dynamic";

const PAGE = 40;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  // ?kind=in (from Customers) or ?kind=out (from Vendors) fixes the side; without it both show.
  const side = sp.kind === "in" || sp.kind === "out" ? sp.kind : null;
  const base = side ? `/billing/payments?kind=${side}` : "/billing/payments";
  const spec: SearchSpec = {
    filters: [
      ...(side ? [] : [{ key: "kind:in", label: t("Customer payments"), group: "kind" }, { key: "kind:out", label: t("Vendor payments"), group: "kind" }]),
      { key: "status:posted", label: t("Posted"), group: "status" },
      { key: "status:cancelled", label: t("Cancelled"), group: "status" },
      { key: "applied:open", label: t("Not fully applied"), group: "applied" },
      { key: "applied:matched", label: t("Fully applied"), group: "applied" },
      { key: "reconciled:yes", label: t("Reconciled with the bank"), group: "reconciled" },
      { key: "reconciled:no", label: t("Not reconciled"), group: "reconciled" },
      ...(side === "in" ? [] : [{ key: "sent:yes", label: t("Sent"), group: "sent" }, { key: "sent:no", label: t("Not sent"), group: "sent" }]),
    ],
    groupBy: [
      { key: "partner", label: side === "out" ? t("Vendor") : side === "in" ? t("Customer") : t("Partner") },
      { key: "journal", label: t("Journal") },
      { key: "month", label: t("Payment date") },
      ...(side ? [] : [{ key: "kind", label: t("Type") }]),
    ],
    fields: [
      { key: "number", label: t("Number") },
      { key: "partner", label: side === "out" ? t("Vendor") : side === "in" ? t("Customer") : t("Partner") },
      { key: "reference", label: t("Reference") },
    ],
    dates: [{ key: "date", label: t("Payment date") }],
    views: ["list"],
  };
  const state = parseSearch(spec, sp);
  const kinds = filterValues(state, "kind").filter((k): k is "in" | "out" => k === "in" || k === "out");
  const search: PaymentSearch = {
    // From Customers or Vendors the side is fixed, so refunds to customers sit with customer payments.
    side: side === "in" ? "customer" : side === "out" ? "supplier" : undefined,
    kinds,
    statuses: filterValues(state, "status").filter((x): x is Payment["status"] => x === "posted" || x === "cancelled"),
    applied: filterValues(state, "applied").filter((x): x is "open" | "matched" => x === "open" || x === "matched"),
    reconciled: filterValues(state, "reconciled").filter((x): x is "yes" | "no" => x === "yes" || x === "no"),
    sent: filterValues(state, "sent").filter((x): x is "yes" | "no" => x === "yes" || x === "no"),
    q: state.q, number: termValues(state, "number"), partner: termValues(state, "partner"), reference: termValues(state, "reference"),
    date: dateRange(state, "date"),
  };
  const groupBy = state.groupBy as PaymentGroup | "";
  const [{ rows, total }, [sums], groups, canPay, drafts] = await Promise.all([
    orNotFound(listPayments(s, { ...search, page: state.page, pageSize: PAGE })),
    orNotFound(paymentSummary(s, search)),
    groupBy ? orNotFound(paymentSummary(s, { ...search, groupBy })) : Promise.resolve([]),
    userCan(s, "billing.payment", "pay"),
    orNotFound(listDraftPayments(s, { kind: side ?? undefined })),
  ]);
  const METHOD: Record<string, string> = { transfer: t("Bank transfer"), cheque: t("Cheque"), cash: t("Cash"), card: t("Card"), online: t("Online") };
  const KIND = { in: t("Received"), out: t("Paid") };
  const nameOf = (k: string | null) => (k === null ? "—" : groupBy === "kind" ? KIND[k as "in" | "out"] ?? k : k);
  const keyOf = (p: PaymentListRow) => (groupBy === "partner" ? p.party_name : groupBy === "journal" ? p.journal_name : groupBy === "month" ? p.payment_date.slice(0, 7) : p.kind);
  const right = { textAlign: "right" } as const;
  const crumb = side === "in" ? t("Customer payments") : side === "out" ? t("Vendor payments") : t("Payments");

  const row = (p: PaymentListRow) => {
    const cur = p.currency ? `${p.currency} ` : "";
    const open = p.status === "posted" && Number(p.unallocated) > 0;
    return (
      <tr key={p.id}>
        <td><Link href={`/billing/payments/${p.id}`}>{p.number}</Link>{paymentSide(p) !== (p.kind === "in" ? "customer" : "supplier") && <> <span className="badge info">{t("Refund")}</span></>}</td>
        <td>{p.payment_date}</td>
        <td>{p.party_name}</td>
        <td>{p.journal_name}</td>
        {!side && <td>{KIND[p.kind]}</td>}
        <td>{p.ref ?? p.memo ?? ""}</td>
        <td className="num" style={right}>{cur}{groupDigits(p.amount)}</td>
        <td className="num" style={right}>{open ? `${cur}${groupDigits(p.unallocated)}` : ""}</td>
        <td><span className={`badge ${p.status === "cancelled" ? "bad" : open ? "warn" : "ok"}`}>{p.status === "cancelled" ? t("Cancelled") : open ? t("Not fully applied") : t("Fully applied")}</span>{p.sent_on && p.status === "posted" && <> <span className="badge info">{t("Sent")}</span></>}{p.reconciled && p.status === "posted" && <> <span className="badge info">{t("Reconciled")}</span></>}</td>
      </tr>
    );
  };
  const cols = side ? 8 : 9;

  return (
    <main>
      <ControlPanel
        crumbs={[{ label: crumb }]}
        actions={canPay && (
          <>
            <Link className="btn" href={`/billing/payments/new${side ? `?kind=${side}` : ""}`}>{t("New")}</Link>
            <RowMenu>
              {side !== "in" && <Link role="menuitem" className="btn menu-item" href="/billing/payments/run?kind=out">{t("Pay several bills at once")}</Link>}
              {side !== "out" && <Link role="menuitem" className="btn menu-item" href="/billing/payments/run?kind=in">{t("Collect several invoices at once")}</Link>}
            </RowMenu>
          </>
        )}
        search={{ base, spec, state, placeholder: t("Search number, reference or name") }}
        pager={{ base, state, total, pageSize: PAGE }}
      />
      {drafts.length > 0 && (
        <section className="card" style={{ marginBottom: 12 }}>
          <h3>{t("Drafts to post ({n})", { n: drafts.length })}</h3>
          <p className="muted">{t("Prepared but not yet in the books. Posting gives each its number and books it.")}</p>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Date")}</th><th>{t("Partner")}</th><th>{t("Journal")}</th><th>{t("Method")}</th><th>{t("Reference")}</th><th style={right}>{t("Amount")}</th><th /></tr></thead>
            <tbody>{drafts.map((d) => (
              <tr key={d.id}>
                <td>{d.payment_date}</td><td>{d.party_name}</td><td>{d.journal_name}</td>
                <td>{d.method ? METHOD[d.method] : ""}{d.cheque_number ? ` ${d.cheque_number}` : ""}</td><td>{d.ref ?? ""}</td>
                <td className="num" style={right}>{d.currency ? `${d.currency} ` : ""}{groupDigits(d.amount)}</td>
                <td>{canPay && <div className="toolbar" style={{ margin: 0 }}>
                  <Form action={postDraftPaymentsAction} submit={t("Post")}><input type="hidden" name="id" value={d.id} /></Form>
                  <Form action={deleteDraftPaymentAction} submit={t("Remove")} tone="ghost" confirm={t("Remove this draft? Nothing was booked yet.")}><input type="hidden" name="id" value={d.id} /></Form>
                </div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {canPay && drafts.length > 1 && (
            <Form action={postDraftPaymentsAction} submit={t("Post all {n}", { n: drafts.length })} confirm={t("Post all {n} drafts? Each gets its number and goes into the books.", { n: drafts.length })}>
              {drafts.map((d) => <input key={d.id} type="hidden" name="id" value={d.id} />)}
            </Form>
          )}
        </section>
      )}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Number")}</th><th>{t("Date")}</th><th>{side === "out" ? t("Vendor") : side === "in" ? t("Customer") : t("Partner")}</th><th>{t("Journal")}</th>{!side && <th>{t("Type")}</th>}<th>{t("Reference")}</th><th style={right}>{t("Amount")}</th><th style={right}>{t("Not yet applied")}</th><th>{t("Status")}</th></tr></thead>
          <tbody>
            {groupBy
              ? [...new Set(rows.map(keyOf))].flatMap((k) => {
                  const sum = groups.find((x) => x.key === k);
                  return [
                    <tr className="ghead" key={`h-${k}`}><td colSpan={cols - 3}>{nameOf(k)} ({sum?.count ?? rows.filter((p) => keyOf(p) === k).length})</td><td className="num" style={right}>{groupDigits(sum?.amount ?? "")}</td><td className="num" style={right}>{groupDigits(sum?.unallocated ?? "")}</td><td /></tr>,
                    ...rows.filter((p) => keyOf(p) === k).map(row),
                  ];
                })
              : rows.map(row)}
            {rows.length === 0 && <tr><td colSpan={cols} className="muted">{t("No payments match.")}</td></tr>}
          </tbody>
          {sums && sums.count > 0 && (
            <tfoot><tr><td colSpan={cols - 3} className="muted">{t("{count} in total, in the company currency", { count: sums.count })}</td><td className="num" style={right}>{groupDigits(sums.amount)}</td><td className="num" style={right}>{groupDigits(sums.unallocated)}</td><td /></tr></tfoot>
          )}
        </table>
      </div>
    </main>
  );
}
