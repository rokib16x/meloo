import Link from "next/link";
import { getLockDate, listMoves, trialBalance } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";
import { withTenant } from "@/platform/db/tx";
import { financeDashboard } from "@modules/billing/dashboard";
import { DashboardCard, DashboardGrid, KpiStrip } from "../ui/kit/dashboard";
import { ControlPanel } from "../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function AccountingHome() {
  const s = await requireSession();
  const t = await getT();
  const [drafts, posted, lock, tb] = await orNotFound(Promise.all([listMoves(s, { status: "draft", pageSize: 1 }), listMoves(s, { status: "posted", pageSize: 1 }), getLockDate(s), trialBalance(s)]));
  const hasBilling = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'billing' AND state = 'installed'")).rowCount)) === 1;
  const fin = hasBilling ? await financeDashboard(s).catch(() => null) : null;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Accounting") }]} />
      {fin && (
        <>
          <KpiStrip items={[
            { label: t("Owed to us"), value: fin.receivable, href: "/billing?type=customer" },
            { label: t("We owe"), value: fin.payable, href: "/billing?type=supplier" },
            ...(fin.bank ? [{ label: t("Bank"), value: fin.bank.balance, href: "/accounting/reconcile" }] : []),
            { label: t("VAT this month"), value: fin.vatThisMonth, href: "/billing/reports/vat" },
          ]} />
          <DashboardGrid>
            <DashboardCard accent title={t("Sales")} primary={{ label: t("New invoice"), href: "/billing/new?kind=out_invoice" }}
              figures={[
                { label: t("{n} to post", { n: fin.sales.drafts }), value: "", href: "/billing?type=customer&status=draft" },
                { label: t("{n} unpaid", { n: fin.sales.open.count }), value: fin.sales.open.amount, href: "/billing?type=customer&unpaid=1" },
                { label: t("{n} late", { n: fin.sales.late.count }), value: fin.sales.late.amount, href: "/billing/followups", tone: fin.sales.late.count ? "bad" : undefined },
              ]} bars={fin.sales.months.map((m) => ({ label: m.label, value: m.value }))} />
            <DashboardCard title={t("Purchases")} primary={{ label: t("New bill"), href: "/billing/new?kind=in_bill" }}
              figures={[
                { label: t("{n} to post", { n: fin.purchases.drafts }), value: "", href: "/billing?type=supplier&status=draft" },
                { label: t("{n} to pay", { n: fin.purchases.open.count }), value: fin.purchases.open.amount, href: "/billing?type=supplier&unpaid=1" },
                { label: t("{n} late", { n: fin.purchases.late.count }), value: fin.purchases.late.amount, tone: fin.purchases.late.count ? "bad" : undefined },
              ]} bars={fin.purchases.months.map((m) => ({ label: m.label, value: m.value }))} />
            {fin.bank && (
              <DashboardCard title={t("Bank")} primary={{ label: t("Reconcile"), href: "/accounting/reconcile" }}
                figures={[{ label: t("Balance in the books"), value: fin.bank.balance }, { label: t("{n} statement lines to match", { n: fin.bank.toMatch }), value: "", href: "/accounting/reconcile", tone: fin.bank.toMatch ? "warn" : undefined }]} />
            )}
          </DashboardGrid>
        </>
      )}
      {!fin && <h1>{t("Accounting")}</h1>}
      <div className="grid" style={{ marginTop: 16 }}>
        <Link href="/accounting/entries?status=draft" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{drafts.total}</h3><p className="muted">{t("draft entries waiting to be posted")}</p>
        </Link>
        <Link href="/accounting/entries?status=posted" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{posted.total}</h3><p className="muted">{t("posted entries")}</p>
        </Link>
        <Link href="/accounting/reports/trial-balance" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{tb.total_debit}</h3><p className="muted">{t("total debits = total credits")}</p>
        </Link>
        <Link href="/accounting/settings" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{lock ?? t("Open")}</h3><p className="muted">{t("books closed up to")}</p>
        </Link>
      </div>
    </main>
  );
}
