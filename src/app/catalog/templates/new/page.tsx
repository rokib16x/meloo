import Link from "next/link";
import { notFound } from "next/navigation";
import { listCategories, listUnits } from "@modules/catalog/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { createTemplateAction } from "../../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewTemplate() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "catalog.template", "create"))) notFound();
  const [categories, { units }] = await Promise.all([listCategories(s), listUnits(s)]);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/templates">{t("← Templates")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("New template") }]} />
      <div className="card">
        <Form action={createTemplateAction} submit={t("Create the products")}>
          <label>{t("Name")}<input name="name" required placeholder="T-shirt" /></label>
          <label>{t("Base code")}<input name="baseSku" required placeholder="TEE" /><span className="muted">{t("Each product's code is this plus its choices, like TEE-M-RED.")}</span></label>
          <label>{t("Choices, one attribute per line")}<textarea name="attributes" rows={3} required placeholder={"Size: S, M, L\\nColour: Red, Blue"} /></label>
          <label>{t("Unit")}<select name="uomId">{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label>{t("Category")}<select name="categoryId"><option value="">{t("None")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>{t("Sale price")}<input name="salePrice" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("Cost")}<input name="cost" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("Tracking")}<select name="tracking"><option value="none">{t("None")}</option><option value="lot">{t("Batch")}</option><option value="lot_expiry">{t("Batch and expiry")}</option><option value="serial">{t("Serial number")}</option></select></label>
        </Form>
      </div>
    </main>
  );
}
