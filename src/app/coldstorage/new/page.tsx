import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions } from "@modules/accounting/service";
import { listRooms } from "@modules/coldstorage/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { createContractAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewContract() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "coldstorage.contract", "bill"))) notFound();
  const [{ rows: clients }, rooms, outlets, dims] = await Promise.all([listParties(s, { role: "customer", pageSize: 300 }), listRooms(s), outletChoices(s, catalogue, "coldstorage.contract", "create"), listDimensions(s).catch(() => [])]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/coldstorage">{t("← Contracts")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("New storage contract") }]} />
      <div className="card">
        <Form action={createContractAction} submit={t("Create contract")}>
          <label>{t("Client")}<select name="clientId">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>{t("Room")}<select name="roomId"><option value="">{t("Not tied to a room")}</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>{t("Billing")}<select name="mode"><option value="both">{t("Room rent and weight")}</option><option value="room">{t("Room rent only")}</option><option value="weight">{t("By weight only")}</option></select></label>
          <label>{t("Monthly room rent")}<input name="monthlyRent" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("Discount on rent, %")}<input name="discountPct" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("Rate per kg per day")}<input name="ratePerKgDay" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("VAT on invoices, %")}<input name="taxRate" inputMode="decimal" defaultValue="15" /></label>
          <label>{t("Starts")}<input name="startDate" type="date" defaultValue={today} required /></label>
          <label>{t("Ends (optional)")}<input name="endDate" type="date" /></label>
          {dims.map((d) => (
            <label key={d.id}>{t("{name} tag", { name: d.name })}<select name="tag"><option value="">—</option>{d.values.filter((v) => v.is_active).map((v) => <option key={v.id} value={`${d.id}:${v.id}`}>{v.name}</option>)}</select></label>
          ))}
          <label>{t("Note")}<input name="note" /></label>
        </Form>
      </div>
    </main>
  );
}
