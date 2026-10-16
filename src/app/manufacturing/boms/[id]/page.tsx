import { notFound } from "next/navigation";
import { getBom } from "@modules/manufacturing/service";
import { listProducts } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { BomForm } from "../../bom-form";
import { deleteBomAction, saveBomAction, toggleBomAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function BomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const bom = await getBom(s, id).catch(() => notFound());
  const [{ rows }, canEdit, canDelete] = await Promise.all([listProducts(s, { pageSize: 500 }), userCan(s, "manufacturing.bom", "write"), userCan(s, "manufacturing.bom", "delete")]);
  const goods = rows.filter((p) => p.kind === "goods").map((p) => ({ id: p.id, name: p.name, sku: p.sku }));
  const idField = <input type="hidden" name="id" value={bom.id} />;
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Bills of materials"), href: "/manufacturing/boms" }, { label: bom.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canEdit && <Form action={toggleBomAction} submit={bom.is_active ? t("Switch off") : t("Switch on")} className="">{idField}<input type="hidden" name="active" value={bom.is_active ? "no" : "yes"} /></Form>}
          {canDelete && <Form action={deleteBomAction} submit={t("Delete")} className="">{idField}</Form>}
        </div></div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("Parts"), count: bom.lines, href: "#" }, ...(bom.cost !== null ? [{ label: t("Cost each"), count: bom.cost, href: "#" }] : [])]} />
      <p className="lead">{bom.number} · {t("makes {n} of {product}", { n: Number(bom.qty_produced), product: bom.product_name })}</p>
      {canEdit ? <div className="card"><BomForm action={saveBomAction} bom={bom} products={goods} submit={t("Save")} /></div> : (
        <div className="scroll"><table className="data"><thead><tr><th>{t("Part")}</th><th style={right}>{t("Quantity")}</th></tr></thead><tbody>{bom.lines_detail.map((l) => <tr key={l.id}><td>{l.product_name} <span className="muted">{l.sku}</span></td><td className="num" style={right}>{Number(l.qty)}</td></tr>)}</tbody></table></div>
      )}
    </main>
  );
}
