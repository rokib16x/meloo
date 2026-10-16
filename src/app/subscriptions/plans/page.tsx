import { listPlans } from "@modules/subscriptions/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deletePlanAction, savePlanAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Plans() {
  const s = await requireSession();
  const t = await getT();
  const [plans, canEdit] = await orNotFound(Promise.all([listPlans(s, true), userCan(s, "subscriptions.plan", "write")]));
  const units = (v: string) => <>{[["week", t("Weeks")], ["month", t("Months")], ["year", t("Years")]].map(([k, l]) => <option key={k} value={k} selected={k === v}>{l}</option>)}</>;
  return (
    <main style={{ maxWidth: 760 }}>
      <ControlPanel crumbs={[{ label: t("Subscriptions"), href: "/subscriptions" }, { label: t("Plans") }]} />
      <p className="muted">{t("A plan says how often a subscription is invoiced.")}</p>
      {plans.map((p) => (
        <div className="card" key={p.id} style={{ marginBottom: 12 }}>
          {canEdit ? (
            <>
              <Form action={savePlanAction} submit={t("Save")} className="inline-row">
                <input type="hidden" name="id" value={p.id} />
                <input name="name" defaultValue={p.name} required />
                <input name="intervalCount" type="number" min={1} defaultValue={p.interval_count} style={{ width: 80 }} />
                <select name="intervalUnit">{units(p.interval_unit)}</select>
                <label className="inline"><input type="checkbox" name="isActive" defaultChecked={p.is_active} /> {t("In use")}</label>
              </Form>
              <Form action={deletePlanAction} submit={t("Delete")} className=""><input type="hidden" name="id" value={p.id} /></Form>
            </>
          ) : <p>{p.name}</p>}
        </div>
      ))}
      {canEdit && <div className="card"><Form action={savePlanAction} submit={t("Add a plan")}>
        <label>{t("Name")}<input name="name" required /></label>
        <label>{t("Every")}<input name="intervalCount" type="number" min={1} defaultValue={1} /></label>
        <label>{t("Unit")}<select name="intervalUnit">{units("month")}</select></label>
      </Form></div>}
    </main>
  );
}
