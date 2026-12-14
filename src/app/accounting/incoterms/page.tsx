import { INCOTERMS } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

/** The Incoterms 2020 rules invoices and bills can name, with who carries the cost and risk. */
export default async function IncotermsPage() {
  await requireSession();
  const t = await getT();
  const NAME: Record<(typeof INCOTERMS)[number], string> = {
    EXW: t("Ex works"), FCA: t("Free carrier"), CPT: t("Carriage paid to"), CIP: t("Carriage and insurance paid to"), DAP: t("Delivered at place"),
    DPU: t("Delivered at place unloaded"), DDP: t("Delivered duty paid"), FAS: t("Free alongside ship"), FOB: t("Free on board"), CFR: t("Cost and freight"), CIF: t("Cost, insurance and freight"),
  };
  const SEA = new Set(["FAS", "FOB", "CFR", "CIF"]);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Incoterms") }]} />
      <p className="lead">{t("The Incoterms 2020 rules. Name one on an invoice or bill, with its place, to say where the seller's cost and risk end.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Code")}</th><th>{t("Name")}</th><th>{t("Transport")}</th></tr></thead>
        <tbody>{INCOTERMS.map((c) => <tr key={c}><td className="mono">{c}</td><td>{NAME[c]}</td><td>{SEA.has(c) ? t("Sea and inland waterway") : t("Any mode")}</td></tr>)}</tbody>
      </table></div>
    </main>
  );
}
