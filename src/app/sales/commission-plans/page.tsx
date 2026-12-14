import { listCommissionPlans } from "@modules/sales/commission";
import { listUsers } from "@/platform/identity/admin";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteCommissionPlanAction, saveCommissionPlanAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function CommissionPlansPage() {
  const s = await requireSession();
  const t = await getT();
  const [plans, canEdit] = await orNotFound(Promise.all([listCommissionPlans(s), userCan(s, "sales.order", "commissions")]));
  const users = canEdit ? (await listUsers(s).catch(() => [])).filter((u) => u.isActive) : [];
  const fields = (p?: (typeof plans)[number]) => (
    <>
      {p && <><input type="hidden" name="id" value={p.id} /><label className="inline"><input type="checkbox" name="isActive" defaultChecked={p.is_active} /> {t("In use")}</label></>}
      <label>{t("Name")}<input name="name" required maxLength={80} defaultValue={p?.name ?? ""} /></label>
      <label>{t("Rate %")}<input name="rate" required inputMode="decimal" defaultValue={p ? String(Number(p.rate)) : ""} /></label>
      <label>{t("Earned when")}<select name="basis" defaultValue={p?.basis ?? "ordered"}><option value="ordered">{t("Order confirmed")}</option><option value="delivered">{t("Order delivered")}</option></select></label>
      <fieldset><legend>{t("People on this plan")}</legend>{users.map((u) => <label key={u.id} className="inline"><input type="checkbox" name="memberId" value={u.id} defaultChecked={p?.members.some((m) => m.id === u.id)} /> {u.name}</label>)}</fieldset>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Sales"), href: "/sales" }, { label: t("Commission plans") }]} />
      <p className="lead">{t("A plan pays a percentage of net sales. Each person is on one plan; putting them on another plan moves them.")}</p>
      {plans.map((p) => (
        <div className="card" key={p.id}>
          {canEdit ? (
            <>
              <Form action={saveCommissionPlanAction} submit={t("Save")}>{fields(p)}</Form>
              <RowMenu><Form action={deleteCommissionPlanAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></Form></RowMenu>
            </>
          ) : <p><b>{p.name}</b> · {Number(p.rate)}% · {p.members.map((m) => m.name).join(", ") || "—"}</p>}
        </div>
      ))}
      {plans.length === 0 && <p className="muted">{t("No commission plans yet.")}</p>}
      {canEdit && <div className="card"><h3>{t("Add a plan")}</h3><Form action={saveCommissionPlanAction} submit={t("Add a plan")}>{fields()}</Form></div>}
    </main>
  );
}
