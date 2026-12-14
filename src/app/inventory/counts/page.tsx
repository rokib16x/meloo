import Link from "next/link";
import { listCounts } from "@modules/inventory/counts";
import { listLocations } from "@modules/inventory/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";
import { startCountAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Counts() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listCounts(s));
  const canStart = await userCan(s, "inventory.count", "create");
  const places = canStart ? (await listLocations(s)).filter((l) => l.kind === "internal" && l.is_active) : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Stock counts") }]} />
      <p className="lead">{t("Make a sheet for a place, count what is really there, then apply it. Stock is set to what you counted and the difference goes to stock adjustments.")}</p>
      {canStart && (
        <form action={startCountAction} className="toolbar">
          <select name="locationId" aria-label={t("Place")}>{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <button className="btn" type="submit">{t("Start a count")}</button>
        </form>
      )}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Count")}</th><th>{t("Where")}</th><th>{t("Status")}</th><th style={right}>{t("Counted")}</th><th style={right}>{t("Differences")}</th></tr></thead>
        <tbody>
          {rows.map((c) => <tr key={c.id}><td><Link href={`/inventory/counts/${c.id}`}>{c.number}</Link></td><td>{c.location_name}</td><td><span className={`badge ${c.status === "applied" ? "ok" : c.status === "cancelled" ? "bad" : "info"}`}>{t(c.status)}</span></td><td className="num" style={right}>{t("{counted} of {lines}", { counted: c.counted, lines: c.lines })}</td><td className="num" style={right}>{c.differences}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No counts yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
