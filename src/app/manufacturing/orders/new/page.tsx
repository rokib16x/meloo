import { listBoms, listBuildableLocations } from "@modules/manufacturing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { Form } from "../../../ui/form";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { createOrderAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewOrder() {
  const s = await requireSession();
  const t = await getT();
  const [{ rows: boms }, locations] = await orNotFound(Promise.all([listBoms(s, { pageSize: 200 }), listBuildableLocations(s)]));
  return (
    <main style={{ maxWidth: 620 }}>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("New order") }]} />
      {boms.length === 0 ? <p className="note">{t("Add a bill of materials first: it says what goes into the product.")}</p> : (
        <div className="card"><Form action={createOrderAction} submit={t("Create order")}>
          <label>{t("What to make")}<select name="bomId">{boms.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.number}) · {t("makes {n}", { n: Number(b.qty_produced) })}</option>)}</select></label>
          <label>{t("How many")}<input name="qty" inputMode="decimal" required /></label>
          <label>{t("Parts come from, and the product goes to")}<select name="locationId">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label>{t("Planned for")}<input name="scheduledDate" type="date" /></label>
          <label>{t("Deadline")}<input name="deadline" type="date" /></label>
          <label>{t("Note")}<input name="note" /></label>
        </Form></div>
      )}
    </main>
  );
}
