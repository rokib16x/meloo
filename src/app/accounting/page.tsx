import { getLockDate, journalCards, listMoves, type JournalCard } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";
import { withTenant } from "@/platform/db/tx";
import { financeDashboard } from "@modules/billing/dashboard";
import { DashboardCard, DashboardGrid, KpiStrip, type Figure } from "../ui/kit/dashboard";
import { ControlPanel } from "../ui/kit/control-panel";

export const dynamic = "force-dynamic";

/** The accounting home: the figures that matter across the top, then one card per journal with its work to do and a year of activity. */
export default async function AccountingHome() {
  const s = await requireSession();
  const t = await getT();
  const [journals, drafts, lock] = await orNotFound(Promise.all([journalCards(s), listMoves(s, { status: "draft", pageSize: 1 }), getLockDate(s)]));
  const hasBilling = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'billing' AND state = 'installed'")).rowCount)) === 1;
  const fin = hasBilling ? await financeDashboard(s).catch(() => null) : null;
  const entries = (j: JournalCard, status?: string) => `/accounting/entries?${new URLSearchParams({ journal: j.id, ...(status ? { status } : {}) })}`;
  // The first sales and purchase journals carry the invoice and bill figures; others show their own entries.
  const firstOf = (kind: JournalCard["kind"]) => journals.find((j) => j.kind === kind)?.id;

  const card = (j: JournalCard) => {
    const draftFig: Figure = { label: t("{n} to post", { n: j.drafts }), value: "", href: entries(j, "draft"), tone: j.drafts ? "warn" : undefined };
    const monthFig: Figure = { label: t("{n} posted this month", { n: j.thisMonth.count }), value: j.thisMonth.amount, href: entries(j, "posted") };
    const bars = j.months.map((m) => ({ label: m.label, value: m.value }));
    if (j.kind === "sales" && fin && j.id === firstOf("sales"))
      return <DashboardCard key={j.id} accent title={j.name} titleHref="/billing?type=customer" primary={{ label: t("New invoice"), href: "/billing/new?kind=out_invoice" }} axis bars={bars}
        figures={[
          { label: t("{n} to validate", { n: fin.sales.drafts }), value: "", href: "/billing?type=customer&status=draft" },
          { label: t("{n} unpaid", { n: fin.sales.open.count }), value: fin.sales.open.amount, href: "/billing?type=customer&unpaid=1" },
          { label: t("{n} late", { n: fin.sales.late.count }), value: fin.sales.late.amount, href: "/billing/followups", tone: fin.sales.late.count ? "bad" : undefined },
        ]} />;
    if (j.kind === "purchase" && fin && j.id === firstOf("purchase"))
      return <DashboardCard key={j.id} accent title={j.name} titleHref="/billing?type=supplier" primary={{ label: t("New bill"), href: "/billing/new?kind=in_bill" }} axis bars={bars}
        figures={[
          { label: t("{n} to validate", { n: fin.purchases.drafts }), value: "", href: "/billing?type=supplier&status=draft" },
          { label: t("{n} to pay", { n: fin.purchases.open.count }), value: fin.purchases.open.amount, href: "/billing?type=supplier&unpaid=1" },
          { label: t("{n} late", { n: fin.purchases.late.count }), value: fin.purchases.late.amount, tone: fin.purchases.late.count ? "bad" : undefined },
        ]} />;
    if (j.kind === "bank")
      return <DashboardCard key={j.id} title={j.name} titleHref={entries(j)} primary={{ label: t("Reconcile"), href: "/accounting/reconcile" }} secondary={{ label: t("New entry"), href: "/accounting/entries/new" }} axis bars={bars}
        figures={[
          { label: t("Balance"), value: j.balance ?? "0.00" },
          ...(fin?.bank && j.id === firstOf("bank") ? [{ label: t("{n} statement lines to match", { n: fin.bank.toMatch }), value: "", href: "/accounting/reconcile", tone: fin.bank.toMatch ? ("warn" as const) : undefined }] : []),
          draftFig,
        ]} />;
    if (j.kind === "cash")
      return <DashboardCard key={j.id} title={j.name} titleHref={entries(j)} primary={{ label: t("New entry"), href: "/accounting/entries/new" }} axis bars={bars}
        figures={[{ label: t("Balance"), value: j.balance ?? "0.00" }, draftFig]} />;
    return <DashboardCard key={j.id} title={j.name} titleHref={entries(j)} primary={{ label: t("New entry"), href: "/accounting/entries/new" }} axis bars={bars} figures={[draftFig, monthFig]} />;
  };

  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Dashboard") }]} />
      <KpiStrip items={[
        ...(fin ? [
          { label: t("Receivable"), value: fin.receivable, href: "/billing?type=customer&unpaid=1" },
          { label: t("Payable"), value: fin.payable, href: "/billing?type=supplier&unpaid=1" },
          ...(fin.bank ? [{ label: t("Bank"), value: fin.bank.balance, href: "/accounting/reconcile" }] : []),
          { label: t("VAT this month"), value: fin.vatThisMonth, href: "/billing/reports/vat" },
        ] : []),
        { label: t("Entries to post"), value: String(drafts.total), href: "/accounting/entries?status=draft", tone: drafts.total ? "warn" : undefined },
        { label: t("Books closed up to"), value: lock ?? t("Open"), href: "/accounting/settings" },
      ]} />
      <DashboardGrid>{journals.map(card)}</DashboardGrid>
    </main>
  );
}
