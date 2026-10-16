import { listPlans } from "@modules/subscriptions/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { LinesEditor } from "../lines-editor";
import { createSubscriptionAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewSubscription() {
  const s = await requireSession();
  const t = await getT();
  const [plans, { rows }] = await orNotFound(Promise.all([listPlans(s), listParties(s, { pageSize: 300 })]));
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Subscriptions"), href: "/subscriptions" }, { label: t("New subscription") }]} />
      <div className="card"><Form action={createSubscriptionAction} submit={t("Create subscription")}>
        <label>{t("Customer")}<select name="customerId" required><option value="" />{rows.filter((c) => c.is_customer).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>{t("Plan")}<select name="planId" required>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>{t("First invoice on")}<input name="startDate" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
        <label>{t("Ends on (optional)")}<input name="endDate" type="date" /></label>
        <label>{t("Payment due after (days)")}<input name="termsDays" type="number" min={0} defaultValue={0} /></label>
        <label className="inline"><input type="checkbox" name="autoPost" /> {t("Confirm each invoice automatically")}</label>
        <LinesEditor />
      </Form></div>
    </main>
  );
}
