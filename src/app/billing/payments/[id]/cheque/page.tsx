import { notFound } from "next/navigation";
import { chequePrint } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { PageHeader } from "../../../../ui/page-header";
import { groupDigits } from "../../../../ui/format";

export const dynamic = "force-dynamic";

// A cheque leaf is about 203 x 89 mm. On screen it is drawn as a card; printed, only the leaf prints, at its real size,
// so it can be printed onto a blank cheque or kept as the payment's counterfoil.
const CSS = `
.cheque { position: relative; width: 203mm; max-width: 100%; aspect-ratio: 203 / 89; box-sizing: border-box; padding: 7mm 9mm;
  border: 1px solid var(--border-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--text);
  font-variant-numeric: tabular-nums; display: grid; grid-template-rows: auto auto 1fr auto; gap: 3mm; }
.cheque .crossing { position: absolute; top: 4mm; left: 9mm; padding: 1mm 3mm; border-top: 1px solid currentColor; border-bottom: 1px solid currentColor;
  transform: rotate(-12deg); transform-origin: left top; font-size: 11px; font-weight: 600; letter-spacing: .04em; }
.cheque .top { display: flex; justify-content: flex-end; gap: 3mm; align-items: baseline; }
.cheque .date { font-size: 15px; font-weight: 600; letter-spacing: .12em; }
.cheque .line { display: flex; gap: 3mm; align-items: baseline; border-bottom: 1px solid var(--border-strong); padding-bottom: 1mm; }
.cheque .label { color: var(--text-muted); font-size: 12px; white-space: nowrap; }
.cheque .value { font-size: 15px; font-weight: 600; }
.cheque .words { display: grid; grid-template-columns: 1fr 52mm; gap: 6mm; align-items: center; }
.cheque .figure { border: 1.5px solid var(--text); border-radius: 2mm; padding: 2mm 3mm; text-align: right; font-size: 17px; font-weight: 700; }
.cheque .foot { display: flex; justify-content: space-between; align-items: flex-end; font-size: 12px; color: var(--text-muted); }
.cheque .sign { text-align: center; min-width: 60mm; border-top: 1px solid var(--border-strong); padding-top: 1mm; }
@media print {
  @page { size: 203mm 89mm; margin: 0; }
  main > :not(.cheque) { display: none !important; }
  .cheque { border: 0; border-radius: 0; width: 203mm; height: 89mm; background: #fff; color: #000; }
  .cheque .label, .cheque .foot { color: #000; }
}
`;

export default async function ChequePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const c = await chequePrint(s, id).catch(() => notFound());
  const p = c.payment;
  const date = p.payment_date.split("-").reverse().join("");
  return (
    <main>
      <style>{CSS}</style>
      <PageHeader
        printable
        back={{ href: `/billing/payments/${p.id}`, label: p.number }}
        title={t("Cheque {number}", { number: p.cheque_number ?? "" })}
        sub={t("Print it onto a blank cheque leaf, or keep it as the counterfoil. The page prints at cheque size (203 x 89 mm).")}
      />
      {c.layout ? (
        // Lined up to this bank's leaf: each field at its place, nothing else printed.
        <div className="cheque" style={{ display: "block", padding: 0 }}>
          {c.layout.crossing && <span className="crossing">{t("A/C Payee only")}</span>}
          <span className="date" style={{ position: "absolute", top: `${c.layout.dateTop}mm`, left: `${c.layout.dateLeft}mm` }}>{date}</span>
          <span className="value" style={{ position: "absolute", top: `${c.layout.payeeTop}mm`, left: `${c.layout.payeeLeft}mm` }}>{p.party_name}</span>
          <span className="value" style={{ position: "absolute", top: `${c.layout.wordsTop}mm`, left: `${c.layout.wordsLeft}mm`, maxWidth: "120mm" }}>{c.amount_in_words}</span>
          <span className="value" style={{ position: "absolute", top: `${c.layout.figuresTop}mm`, left: `${c.layout.figuresLeft}mm` }}>{groupDigits(c.amount)}/=</span>
        </div>
      ) : (
      <div className="cheque">
        <span className="crossing">{t("A/C Payee only")}</span>
        <div className="top"><span className="label">{t("Date")}</span><span className="date">{date}</span></div>
        <div className="line"><span className="label">{t("Pay")}</span><span className="value">{p.party_name}</span></div>
        <div className="words">
          <div className="line"><span className="label">{t("The sum of")}</span><span className="value">{c.amount_in_words}</span></div>
          <div className="figure">{c.currency} {groupDigits(c.amount)}/=</div>
        </div>
        <div className="foot">
          <span>{p.cheque_number ? t("Cheque no. {number}", { number: p.cheque_number }) : ""} · {p.number}</span>
          <span className="sign">{t("For {company}", { company: c.company })}</span>
        </div>
      </div>
      )}
    </main>
  );
}
