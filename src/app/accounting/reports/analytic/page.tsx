import { currentFiscalYear } from "@modules/accounting/setup";
import Link from "next/link";
import { analyticReport, listDimensions, type AnalyticDim } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { Pivot } from "@/app/ui/kit/pivot";

export const dynamic = "force-dynamic";

const DIMS: AnalyticDim[] = ["value", "account", "month", "partner", "journal"];
const SCOPES = ["pl", "all"] as const;

/** Tagged ledger lines of one tag category as a pivot: earned less spent per tag, by month, account, partner or journal. */
export default async function AnalyticReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const dims = await orNotFound(listDimensions(s));
  const dimension = dims.find((d) => d.key === sp.dim) ?? dims[0];
  // This fiscal year by default (it may run July to June).
  const fy = await currentFiscalYear(s).catch(() => ({ from: `${new Date().getUTCFullYear()}-01-01`, to: `${new Date().getUTCFullYear()}-12-31` }));
  const from = sp.from || fy.from;
  const to = sp.to || fy.to;
  const cols = (DIMS as string[]).includes(sp.cols ?? "") ? (sp.cols as AnalyticDim) : "month";
  const rawRows = (DIMS as string[]).includes(sp.rows ?? "") ? (sp.rows as AnalyticDim) : "value";
  const rows = rawRows === cols ? (cols === "value" ? "account" : "value") : rawRows;
  const scope = (SCOPES as readonly string[]).includes(sp.scope ?? "") ? (sp.scope as (typeof SCOPES)[number]) : "pl";
  const DIM: Record<AnalyticDim, string> = { value: dimension?.name ?? t("Tag"), account: t("Account"), month: t("Month"), partner: t("Partner"), journal: t("Journal") };
  const cells = dimension
    ? await orNotFound(analyticReport(s, { dimensionKey: dimension.key, rows, cols, from, to, accountTypes: scope === "pl" ? ["income", "expense"] : undefined }))
    : [];
  const href = (o: Partial<Record<"dim" | "rows" | "cols" | "scope", string>>) => {
    const q = new URLSearchParams({ dim: dimension?.key ?? "", rows, cols, scope, from, to, ...o });
    return `/accounting/reports/analytic?${q}`;
  };
  const seg = (label: string, items: { key: string; label: string; on: boolean; href: string }[]) => (
    <>
      <span className="muted">{label}</span>
      <nav className="seg" aria-label={label}>{items.map((i) => <Link key={i.key} className={i.on ? "on" : undefined} aria-current={i.on ? "true" : undefined} href={i.href}>{i.label}</Link>)}</nav>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Analytic report") }]} />
      {!dimension ? (
        <p className="muted">{t("No tag categories yet. Add one under Accounting settings, then tag lines on entries.")} <Link href="/accounting/settings">{t("Accounting settings")}</Link></p>
      ) : (
        <>
          <form className="toolbar" action="/accounting/reports/analytic">
            <input type="hidden" name="dim" value={dimension.key} /><input type="hidden" name="rows" value={rows} /><input type="hidden" name="cols" value={cols} /><input type="hidden" name="scope" value={scope} />
            <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
            <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
            <button className="btn ghost" type="submit">{t("Show")}</button>
          </form>
          <div className="toolbar">
            {dims.length > 1 && seg(t("Tag category"), dims.map((d) => ({ key: d.key, label: d.name, on: d.key === dimension.key, href: href({ dim: d.key }) })))}
            {seg(t("Rows"), DIMS.filter((d) => d !== cols).map((d) => ({ key: d, label: DIM[d], on: d === rows, href: href({ rows: d }) })))}
            {seg(t("Columns"), DIMS.filter((d) => d !== rows).map((d) => ({ key: d, label: DIM[d], on: d === cols, href: href({ cols: d }) })))}
            {seg(t("Accounts"), [{ key: "pl", label: t("Income and expenses"), on: scope === "pl", href: href({ scope: "pl" }) }, { key: "all", label: t("All"), on: scope === "all", href: href({ scope: "all" }) }])}
          </div>
          <p className="muted">{t("Posted lines tagged in this category. Income is positive and costs negative, so each total is what the tag earned. Untagged lines are left out; profit by tag with an Untagged row is in Profit and loss.")}</p>
          <Pivot cells={cells} rowLabel={DIM[rows]} colLabel={DIM[cols]} nameOf={(_a, k) => (k === "—" ? t("No partner") : k)} countLabel={t("{n} lines")} />
        </>
      )}
    </main>
  );
}
