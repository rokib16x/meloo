import Link from "next/link";
import { catalogue } from "@modules/index";
import { listContracts, listRooms } from "@modules/coldstorage/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { addRoomAction } from "./actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ColdHome() {
  const s = await requireSession();
  const t = await getT();
  const [contracts, rooms] = await orNotFound(Promise.all([listContracts(s), listRooms(s)]));
  const canSign = await userCan(s, "coldstorage.contract", "bill");
  const canRoom = await userCan(s, "coldstorage.room", "create");
  const outlets = canRoom ? await outletChoices(s, catalogue, "coldstorage.room", "create") : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Cold storage") }]} />
      {canSign && <p><Link className="btn" href="/coldstorage/new">{t("New contract")}</Link></p>}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Client")}</th><th>{t("Room")}</th><th>{t("Billing")}</th><th style={{ textAlign: "right" }}>{t("Rent")}</th><th style={{ textAlign: "right" }}>{t("Per kg/day")}</th><th style={{ textAlign: "right" }}>{t("Held now (kg)")}</th><th>{t("Status")}</th></tr></thead>
          <tbody>
            {contracts.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/coldstorage/${c.id}`}>{c.client_name}</Link></td><td>{c.room_name}</td><td>{c.mode === "room" ? t("By room") : c.mode === "weight" ? t("By weight") : t("Room and weight")}</td>
                <td className="num" style={{ textAlign: "right" }}>{c.mode === "weight" ? "" : c.monthly_rent}</td><td className="num" style={{ textAlign: "right" }}>{c.mode === "room" ? "" : c.rate_per_kg_day}</td>
                <td className="num" style={{ textAlign: "right" }}>{c.kg_now}</td><td><span className={`badge ${c.status === "active" ? "ok" : "bad"}`}>{c.status === "active" ? t("Active") : t("Ended")}</span></td>
              </tr>
            ))}
            {contracts.length === 0 && <tr><td colSpan={7} className="muted">{t("No contracts yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
      <h2>{t("Rooms")}</h2>
      <div className="chips">{rooms.map((r) => <span className="chip" key={r.id}>{r.name}{r.capacity_kg ? " · " + t("{n} kg", { n: Number(r.capacity_kg) }) : ""}</span>)}</div>
      {canRoom && (
        <AddDialog title={t("Add room")} trigger={t("New")} where="top">
          <Form action={addRoomAction} submit={t("Add room")}>
            <label>{t("Name")}<input name="name" required /></label>
            <label>{t("Capacity (kg)")}<input name="capacityKg" inputMode="decimal" /></label>
            <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          </Form>
        </AddDialog>
      )}
    </main>
  );
}
