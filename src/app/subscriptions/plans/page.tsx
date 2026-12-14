import { listCloseReasons, listPlans } from "@modules/subscriptions/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteCloseReasonAction, deletePlanAction, saveCloseReasonAction, savePlanAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function Plans() {
  const s = await requireSession();
  const t = await getT();
  const [plans, canEdit, reasons] = await orNotFound(Promise.all([listPlans(s, true), userCan(s, "subscriptions.plan", "write"), listCloseReasons(s, true)]));
  const units = (v: string) => <>{[["week", t("Weeks")], ["month", t("Months")], ["year", t("Years")]].map(([k, l]) => <option key={k} value={k} selected={k === v}>{l}</option>)}</>;
  return (
    <main>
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
              <RowMenu><Form action={deletePlanAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></Form></RowMenu>
            </>
          ) : <p>{p.name}</p>}
        </div>
      ))}
      {canEdit && <AddDialog title={t("Add a plan")} trigger={t("Add a plan")} where="inline"><Form action={savePlanAction} submit={t("Add a plan")}>
        <label>{t("Name")}<input name="name" required /></label>
        <label>{t("Every")}<input name="intervalCount" type="number" min={1} defaultValue={1} /></label>
        <label>{t("Unit")}<select name="intervalUnit">{units("month")}</select></label>
      </Form></AddDialog>}
      <h2>{t("Why customers leave")}</h2>
      <p className="muted">{t("People pick one of these when they close a subscription. The churn report adds them up.")}</p>
      {reasons.map((r) => (
        <div className="card" key={r.id} style={{ marginBottom: 8 }}>
          {canEdit ? (
            <>
              <Form action={saveCloseReasonAction} submit={t("Save")} className="inline-row">
                <input type="hidden" name="id" value={r.id} />
                <input name="name" defaultValue={r.name} required maxLength={80} />
                <label className="inline"><input type="checkbox" name="isActive" defaultChecked={r.is_active} /> {t("In use")}</label>
                <span className="muted">{t("{n} closed", { n: r.used })}</span>
              </Form>
              {r.used === 0 && <RowMenu><Form action={deleteCloseReasonAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></Form></RowMenu>}
            </>
          ) : <p>{r.name}</p>}
        </div>
      ))}
      {canEdit && <AddDialog title={t("Add a reason")} trigger={t("Add a reason")} where="inline"><Form action={saveCloseReasonAction} submit={t("Add a reason")}><label>{t("Name")}<input name="name" required maxLength={80} /></label></Form></AddDialog>}
    </main>
  );
}
