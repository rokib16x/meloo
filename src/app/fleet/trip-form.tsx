import type { TripView, Vehicle } from "@modules/fleet/service";
import type { Party } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { saveTripAction } from "./actions";

export async function TripForm({ trip, vans, clients, people, outlets }: { trip?: TripView; vans: Vehicle[]; clients: Party[]; people: Party[]; outlets: { id: string; name: string }[] }) {
  const t = await getT();
  const today = new Date().toISOString().slice(0, 10);
  const costRows = [...(trip?.costs ?? []), ...Array.from({ length: 3 }, () => null)].slice(0, Math.max(3, (trip?.costs.length ?? 0) + 1));
  const crewRows = [...(trip?.crew ?? []), ...Array.from({ length: 2 }, () => null)].slice(0, Math.max(2, (trip?.crew.length ?? 0) + 1));
  return (
    <Form action={saveTripAction} submit={trip ? t("Save draft") : t("Create trip")}>
      <input type="hidden" name="id" value={trip?.id ?? ""} />
      <label>{t("Van")}<select name="vehicleId" defaultValue={trip?.vehicle_id}>{vans.filter((v) => v.status === "active").map((v) => <option key={v.id} value={v.id}>{v.reg_no}{v.name ? ` · ${v.name}` : ""}</option>)}</select></label>
      <label>{t("Client (leave empty for our own delivery)")}<select name="clientId" defaultValue={trip?.client_id ?? ""}><option value="">{t("None")}</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{t("Route")}<input name="route" defaultValue={trip?.route ?? ""} required placeholder={t("Dhaka to Chattogram")} /></label>
      <label>{t("Date")}<input name="tripDate" type="date" defaultValue={trip?.trip_date ?? today} required /></label>
      <label>{t("Outlet")}<select name="outletId" defaultValue={trip?.outlet_id}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label>{t("Price charged to the client")}<input name="price" inputMode="decimal" defaultValue={trip?.price ?? "0"} /></label>
      <label>{t("VAT on the price, %")}<input name="taxRate" inputMode="decimal" defaultValue={trip?.tax_rate ?? "0"} /></label>
      <fieldset>
        <legend>{t("Trip costs")}</legend>
        <div style={{ display: "grid", gap: 8 }}>
          {costRows.map((c, i) => (
            <div key={i} style={{ display: "grid", gap: 8, gridTemplateColumns: "1fr 1fr 1fr" }}>
              <select name="costKind" defaultValue={c?.kind ?? "fuel"}><option value="fuel">{t("Fuel")}</option><option value="toll">{t("Toll")}</option><option value="other">{t("Other")}</option></select>
              <input name="costAmount" inputMode="decimal" defaultValue={c?.amount ?? ""} placeholder={t("Amount")} />
              <select name="costPaidBy" defaultValue={c?.paid_by ?? "company"}><option value="company">{t("We paid")}</option><option value="client">{t("Client paid")}</option></select>
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t("Crew pay for this trip")}</legend>
        <div style={{ display: "grid", gap: 8 }}>
          {crewRows.map((c, i) => (
            <div key={i} style={{ display: "grid", gap: 8, gridTemplateColumns: "1.4fr 1fr 1fr 1fr" }}>
              <select name="crewParty" defaultValue={c?.party_id ?? ""}><option value="">—</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <select name="crewRole" defaultValue={c?.role ?? "driver"}><option value="driver">{t("Driver")}</option><option value="helper">{t("Helper")}</option></select>
              <input name="crewAmount" inputMode="decimal" defaultValue={c?.amount ?? ""} placeholder={t("Pay")} />
              <input name="crewAdvance" inputMode="decimal" defaultValue={c && Number(c.advance_deducted) ? c.advance_deducted : ""} placeholder={t("Advance deducted")} />
            </div>
          ))}
        </div>
      </fieldset>
      <label>{t("Note")}<input name="note" defaultValue={trip?.note ?? ""} /></label>
    </Form>
  );
}
