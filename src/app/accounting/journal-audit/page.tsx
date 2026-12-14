import Link from "next/link";
import { notFound } from "next/navigation";
import { journalAudit, verifyChain } from "@modules/accounting/integrity";
import { requireSession } from "@/platform/auth/next";
import { ForbiddenError } from "@/platform/security/authorize";
import { getT } from "@/i18n/server";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

/** Numbering per journal and the secured-entries check, for accounting managers. */
export default async function JournalAuditPage() {
  const s = await requireSession();
  const t = await getT();
  const [audit, chain] = await Promise.all([journalAudit(s), verifyChain(s)]).catch((e) => {
    if (e instanceof ForbiddenError) notFound();
    throw e;
  });
  const drafts = new Map(audit.drafts.map((d) => [d.journal_id, d.count]));
  const broken = chain.filter((c) => c.broken.length || c.unsecured);
  const PROBLEM = { changed: t("changed after posting"), link: t("chain rewritten"), missing: t("entries missing before it") };
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Journal audit") }]} />

      <section className="card" style={{ marginBottom: 12 }}>
        <h3>{t("Secured entries")}</h3>
        {broken.length === 0 ? (
          <p><span className="badge ok">{t("All clear")}</span> {t("Every posted entry is fingerprinted when it is posted, chained to the one before it in the same journal. Checked just now: every fingerprint matches its entry. Entries removed from the end of a journal show as a gap under Numbering.")}</p>
        ) : (
          <p><span className="badge bad">{t("Problems found")}</span> {t("Some posted entries no longer match their fingerprint. They were changed or removed outside the application. Ask whoever runs the database before relying on these books.")}</p>
        )}
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Journal")}</th><th style={right}>{t("Secured")}</th><th>{t("From")}</th><th>{t("To")}</th><th>{t("Result")}</th></tr></thead>
            <tbody>
              {chain.filter((c) => c.secured || c.unsecured).map((c) => (
                <tr key={c.journal_id}>
                  <td>{c.journal_code} · {c.journal_name}</td>
                  <td className="num" style={right}>{c.secured}</td>
                  <td className="num">{c.first_number ?? ""}</td>
                  <td className="num">{c.last_number ?? ""}</td>
                  <td>
                    {c.broken.length === 0 && !c.unsecured ? <span className="badge ok">{t("Intact")}</span> : (
                      <>
                        {c.broken.map((b, i) => <div key={i}><span className="badge bad">{b.number ?? "—"}</span> {PROBLEM[b.problem]}</div>)}
                        {c.unsecured > 0 && <div><span className="badge warn">{t("{n} posted without a fingerprint", { n: c.unsecured })}</span></div>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <h2>{t("Numbering")}</h2>
      <p className="muted">{t("Each journal numbers its entries in a series per year. A posting that fails gives its number back, so a gap means a posted entry is gone.")}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Journal")}</th><th>{t("Series")}</th><th style={right}>{t("Entries")}</th><th>{t("First")}</th><th>{t("Last")}</th><th>{t("Dates")}</th><th>{t("Gaps")}</th><th style={right}>{t("Dated out of order")}</th><th style={right}>{t("Drafts")}</th></tr></thead>
          <tbody>
            {audit.series.map((x) => (
              <tr key={`${x.journal_id}${x.series}`}>
                <td><Link href={`/accounting/entries?journal=${x.journal_id}`}>{x.journal_code}</Link> · {x.journal_name}</td>
                <td className="num">{x.series}</td>
                <td className="num" style={right}>{x.entries}</td>
                <td className="num">{x.first_number}</td>
                <td className="num">{x.last_number}</td>
                <td className="num">{x.first_date} – {x.last_date}</td>
                <td>{x.gaps.length === 0 ? <span className="badge ok">{t("None")}</span> : x.gaps.slice(0, 5).map((g, i) => <span key={i} className="badge bad">{g.from === g.to ? g.from : `${g.from}–${g.to}`}</span>)}</td>
                <td className="num" style={right}>{x.out_of_order || ""}</td>
                <td className="num" style={right}>{drafts.get(x.journal_id) ? <Link href={`/accounting/entries?journal=${x.journal_id}&status=draft`}>{drafts.get(x.journal_id)}</Link> : ""}</td>
              </tr>
            ))}
            {audit.series.length === 0 && <tr><td colSpan={9} className="muted">{t("No posted entries yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
