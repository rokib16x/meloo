import { trialBalance } from "@modules/accounting/service";
import { listAccountTags } from "@modules/accounting/setup";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; tag?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const tb = await orNotFound(trialBalance(s, { from: sp.from || undefined, to: sp.to || undefined, tagId: sp.tag || undefined }));
  const tags = (await listAccountTags(s).catch(() => [])).filter((x) => x.is_active);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Trial balance") }]} />
      <form className="toolbar" action="/accounting/reports/trial-balance">
        <label>{t("From")} <input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
        {tags.length > 0 && <label>{t("Account tag")} <select name="tag" defaultValue={sp.tag ?? ""}><option value="">{t("All accounts")}</option>{tags.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Account")}</th><th style={{ textAlign: "right" }}>{t("Debit")}</th><th style={{ textAlign: "right" }}>{t("Credit")}</th><th style={{ textAlign: "right" }}>{t("Balance")}</th></tr></thead>
          <tbody>
            {tb.rows.map((r) => (
              <tr key={r.account_id}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.debit}</td><td className="num" style={{ textAlign: "right" }}>{r.credit}</td><td className="num" style={{ textAlign: "right" }}>{r.balance}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td><strong>{t("Total")}</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{tb.total_debit}</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{tb.total_credit}</strong></td><td /></tr></tfoot>
        </table>
      </div>
    </main>
  );
}
