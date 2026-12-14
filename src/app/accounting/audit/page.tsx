import Link from "next/link";
import { notFound } from "next/navigation";
import { auditTrail, type AuditKind, type AuditRow } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { ForbiddenError } from "@/platform/security/authorize";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { dateRange, filterValues, parseSearch, termValues, type SearchSpec } from "@/app/ui/kit/search";

export const dynamic = "force-dynamic";

const PAGE = 50;
const KINDS: AuditKind[] = ["invoice", "payment", "entry", "setup"];

export default async function AuditTrailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const KIND: Record<AuditKind, string> = { invoice: t("Invoice"), payment: t("Payment"), entry: t("Journal entry"), setup: t("Setup") };
  const ACTION: Record<string, string> = {
    create: t("Created"), update: t("Changed"), delete: t("Deleted"), post: t("Posted"), cancel: t("Cancelled"), unapply: t("Un-applied"),
    lock: t("Books locked"), early_discount: t("Early-payment discount"), link: t("Payment link made"),
  };
  const spec: SearchSpec = {
    filters: [
      ...KINDS.map((k) => ({ key: `kind:${k}`, label: KIND[k], group: "kind" })),
      { key: "action:create", label: t("Created"), group: "action" },
      { key: "action:update", label: t("Changed"), group: "action" },
      { key: "action:post", label: t("Posted"), group: "action" },
      { key: "action:cancel", label: t("Cancelled"), group: "action" },
      { key: "action:delete", label: t("Deleted"), group: "action" },
    ],
    groupBy: [],
    fields: [{ key: "label", label: t("Document") }, { key: "actor", label: t("Person") }],
    dates: [{ key: "at", label: t("Date") }],
    views: ["list"],
  };
  const base = "/accounting/audit";
  const state = parseSearch(spec, sp);
  const result = await auditTrail(s, {
    kinds: filterValues(state, "kind").filter((k): k is AuditKind => (KINDS as string[]).includes(k)),
    actions: filterValues(state, "action"),
    label: [...termValues(state, "label"), ...(state.q ? [state.q] : [])],
    actor: termValues(state, "actor"),
    at: dateRange(state, "at"),
    page: state.page,
    pageSize: PAGE,
  }).catch((e) => (e instanceof ForbiddenError ? null : Promise.reject(e)));
  if (!result) notFound();
  const href = (r: AuditRow) =>
    !r.record_id || !r.label ? null : r.kind === "invoice" ? `/billing/${r.record_id}` : r.kind === "payment" ? `/billing/payments/${r.record_id}` : r.kind === "entry" ? `/accounting/entries/${r.record_id}` : null;
  const verb = (a: string) => { const last = a.split(".").pop() ?? a; return ACTION[last] ?? last.replace(/_/g, " "); };
  const fieldList = (f: string[]) => (f.length > 4 ? `${f.slice(0, 4).join(", ")} +${f.length - 4}` : f.join(", ")).replace(/_id\b/g, "").replace(/_/g, " ");
  return (
    <main>
      <ControlPanel
        crumbs={[{ label: t("Audit trail") }]}
        search={{ base, spec, state, placeholder: t("Search a document number") }}
        pager={{ base, state, total: result.total, pageSize: PAGE }}
      />
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("When")}</th><th>{t("Person")}</th><th>{t("Type")}</th><th>{t("Document")}</th><th>{t("What happened")}</th></tr></thead>
          <tbody>
            {result.rows.map((r) => {
              const link = href(r);
              return (
                <tr key={r.id}>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>{r.at.slice(0, 16)}</td>
                  <td>{r.actor ?? t("System")}</td>
                  <td>{KIND[r.kind]}</td>
                  <td>{link ? <Link href={link}>{r.label}</Link> : r.label ?? <span className="muted">{t("(removed)")}</span>}</td>
                  <td>{verb(r.action)}{r.fields.length > 0 && <span className="muted" title={r.fields.join(", ")}> · {fieldList(r.fields)}</span>}</td>
                </tr>
              );
            })}
            {result.rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
