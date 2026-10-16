import { listProducts } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { BomForm } from "../../bom-form";
import { createBomAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewBom() {
  const s = await requireSession();
  const t = await getT();
  const { rows } = await orNotFound(listProducts(s, { pageSize: 500 }));
  const goods = rows.filter((p) => p.kind === "goods").map((p) => ({ id: p.id, name: p.name, sku: p.sku }));
  return (
    <main style={{ maxWidth: 760 }}>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Bills of materials"), href: "/manufacturing/boms" }, { label: t("New") }]} />
      <div className="card"><BomForm action={createBomAction} products={goods} submit={t("Create")} /></div>
    </main>
  );
}
