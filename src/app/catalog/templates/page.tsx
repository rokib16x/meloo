import Link from "next/link";
import { listTemplates } from "@modules/catalog/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Templates() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listTemplates(s));
  const canAdd = await userCan(s, "catalog.template", "create");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Product templates") }]} />
      <p className="lead">{t("A template is one item that comes in sizes, colours or other choices. Meloo makes a real product, with its own code, barcode, stock and price, for every combination.")}</p>
      {canAdd && <p><Link className="btn" href="/catalog/templates/new">{t("New template")}</Link></p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Template")}</th><th>{t("Code")}</th><th>{t("Choices")}</th><th style={right}>{t("Products")}</th></tr></thead>
        <tbody>
          {rows.map((tp) => <tr key={tp.id}><td><Link href={`/catalog/templates/${tp.id}`}>{tp.name}</Link></td><td className="mono">{tp.base_sku}</td><td>{Object.entries(tp.attributes).map(([k, v]) => `${k}: ${v.join(", ")}`).join(" · ")}</td><td className="num" style={right}>{tp.variants}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No templates yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
