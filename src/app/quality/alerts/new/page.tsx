import { listProducts } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { withTenant } from "@/platform/db/tx";
import { orNotFound } from "../../../ui/can";
import { Form } from "../../../ui/form";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { createAlertAction } from "../../alert-actions";

export const dynamic = "force-dynamic";

export default async function NewAlert() {
  const s = await requireSession();
  const t = await getT();
  const [{ rows: products }, people] = await orNotFound(Promise.all([listProducts(s, { pageSize: 500 }), withTenant(s.tenantId, async (tx) => (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as { id: string; name: string }[])]));
  return (
    <main style={{ maxWidth: 620 }}>
      <ControlPanel crumbs={[{ label: t("Quality"), href: "/quality" }, { label: t("Alerts"), href: "/quality/alerts" }, { label: t("New alert") }]} />
      <div className="card"><Form action={createAlertAction} submit={t("Raise the alert")}>
        <label>{t("What is the problem?")}<input name="title" required maxLength={160} /></label>
        <label>{t("Product")}<select name="productId"><option value="" />{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>{t("Batch number")}<input name="lotCode" maxLength={60} /></label>
        <label>{t("Priority")}<select name="priority" defaultValue="1"><option value="0">{t("Low")}</option><option value="1">{t("Normal")}</option><option value="2">{t("High")}</option><option value="3">{t("Urgent")}</option></select></label>
        <label>{t("Assigned to")}<select name="assignedTo"><option value="" />{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>{t("Details")}<textarea name="description" rows={4} maxLength={2000} /></label>
      </Form></div>
    </main>
  );
}
