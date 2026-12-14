import Link from "next/link";
import { bookingStats, type StatsBy } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

const BYS: StatsBy[] = ["type", "staff", "resource", "month", "weekday", "status"];

/** Bookings counted by kind, person, resource, month, weekday or status, with the people coming (party size and guests). */
export default async function BookingReport({ searchParams }: { searchParams: Promise<{ by?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const by = (BYS as string[]).includes(sp.by ?? "") ? (sp.by as StatsBy) : "type";
  const rows = await orNotFound(bookingStats(s, by, { dayFrom: sp.from, dayTo: sp.to }));
  const LABEL: Record<StatsBy, string> = { type: t("Appointment"), staff: t("Staff"), resource: t("Resource"), month: t("Month"), weekday: t("Weekday"), status: t("Status") };
  const STATUS: Record<string, string> = { pending: t("To confirm"), confirmed: t("Confirmed"), cancelled: t("Cancelled") };
  const keep = (x: Record<string, string>) => `/appointments/reports?${new URLSearchParams(Object.entries({ by, from: sp.from ?? "", to: sp.to ?? "", ...x }).filter(([, v]) => v))}`;
  const total = (k: "bookings" | "confirmed" | "pending" | "cancelled" | "people") => rows.reduce((n, r) => n + r[k], 0);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Bookings analysis") }]}>
        <p className="toolbar">{BYS.map((b) => <Link key={b} href={keep({ by: b })} className={`chip${b === by ? " on" : ""}`}>{LABEL[b]}</Link>)}</p>
        <form className="toolbar" action="/appointments/reports">
          <input type="hidden" name="by" value={by} />
          <label>{t("From")} <input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
          <label>{t("To")} <input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
          <button className="btn ghost" type="submit">{t("Show")}</button>
        </form>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{LABEL[by]}</th><th className="num">{t("Bookings")}</th><th className="num">{t("Confirmed")}</th><th className="num">{t("To confirm")}</th><th className="num">{t("Cancelled")}</th><th className="num">{t("People coming")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}><td>{by === "status" ? STATUS[r.key] ?? r.key : by === "weekday" ? r.key.slice(2) : r.key}</td><td className="num">{r.bookings}</td><td className="num">{r.confirmed}</td><td className="num">{r.pending}</td><td className="num">{r.cancelled}</td><td className="num">{r.people}</td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No bookings in this period.")}</td></tr>}
        </tbody>
        {rows.length > 0 && <tfoot><tr><th>{t("Total")}</th><th className="num">{total("bookings")}</th><th className="num">{total("confirmed")}</th><th className="num">{total("pending")}</th><th className="num">{total("cancelled")}</th><th className="num">{total("people")}</th></tr></tfoot>}
      </table></div>
    </main>
  );
}
