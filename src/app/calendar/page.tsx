import Link from "next/link";
import { listEvents, type EventView } from "@modules/calendar/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";

export const dynamic = "force-dynamic";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ m?: string; mine?: string; view?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const now = new Date();
  const m = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : iso(now).slice(0, 7);
  const first = new Date(`${m}-01T00:00:00Z`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const prev = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1));
  const mine = sp.mine === "1";
  const list = sp.view === "list";
  // The grid starts on the Monday on or before the 1st and runs whole weeks past the end of the month.
  const gridStart = addDays(first, -((first.getUTCDay() + 6) % 7));
  const weeks = Math.ceil(((next.getTime() - gridStart.getTime()) / 86400000) / 7);
  const gridEnd = addDays(gridStart, weeks * 7);
  const events = await orNotFound(listEvents(s, { from: gridStart.toISOString(), to: gridEnd.toISOString(), mine }));
  const q = (extra: Record<string, string>) => `/calendar?${new URLSearchParams({ ...(mine ? { mine: "1" } : {}), ...(list ? { view: "list" } : {}), ...extra })}`;
  const monthName = first.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" });
  const byDay = new Map<string, EventView[]>();
  for (const e of events) {
    // A meeting shows on every day it covers.
    for (let d = new Date(`${e.starts_at.slice(0, 10)}T00:00:00Z`); d <= new Date(e.ends_at); d = addDays(d, 1)) byDay.set(iso(d), [...(byDay.get(iso(d)) ?? []), e]);
  }
  const days = [t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat"), t("Sun")];
  const time = (e: EventView) => (e.all_day ? "" : new Date(e.starts_at).toISOString().slice(11, 16) + " ");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Calendar") }]} actions={<Link className="btn" href="/calendar/new">{t("New meeting")}</Link>}>
        <p className="toolbar">
          <Link href={q({ m: iso(prev).slice(0, 7) })} aria-label={t("Previous month")}>←</Link>
          <b>{monthName}</b>
          <Link href={q({ m: iso(next).slice(0, 7) })} aria-label={t("Next month")}>→</Link>
          <Link href={q({ m: iso(now).slice(0, 7) })}>{t("Today")}</Link>
          <Link href={`/calendar?${new URLSearchParams({ m, ...(list ? {} : { view: "list" }), ...(mine ? { mine: "1" } : {}) })}`} className="chip">{list ? t("Month") : t("Agenda")}</Link>
          <Link href={`/calendar?${new URLSearchParams({ m, ...(list ? { view: "list" } : {}), ...(mine ? {} : { mine: "1" }) })}`} className={`chip${mine ? " on" : ""}`}>{t("Only mine")}</Link>
        </p>
      </ControlPanel>
      {list ? (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("When")}</th><th>{t("Meeting")}</th><th>{t("Where")}</th><th>{t("Organiser")}</th><th>{t("Attendees")}</th></tr></thead>
          <tbody>
            {events.filter((e) => e.starts_at.slice(0, 7) === m).map((e) => (
              <tr key={e.id}><td>{e.starts_at.slice(0, 10)} {time(e)}</td><td><Link href={`/calendar/${e.id}`}>{e.title}</Link></td><td>{e.location}</td><td>{e.organizer_name}</td><td>{e.attendees.length}</td></tr>
            ))}
            {!events.some((e) => e.starts_at.slice(0, 7) === m) && <tr><td colSpan={5} className="muted">{t("No meetings this month.")}</td></tr>}
          </tbody>
        </table></div>
      ) : (
        <div className="scroll"><table className="data calendar-grid" style={{ tableLayout: "fixed" }}>
          <thead><tr>{days.map((d) => <th key={d}>{d}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: weeks }, (_, w) => (
              <tr key={w}>
                {Array.from({ length: 7 }, (_, i) => {
                  const d = addDays(gridStart, w * 7 + i);
                  const key = iso(d);
                  const inMonth = key.slice(0, 7) === m;
                  return (
                    <td key={key} style={{ verticalAlign: "top", height: 96, opacity: inMonth ? 1 : 0.5, ...(key === iso(now) ? { outline: "2px solid var(--primary)", outlineOffset: -2 } : {}) }}>
                      <Link href={`/calendar/new?date=${key}`} className="muted" aria-label={t("New meeting on {date}", { date: key })}>{d.getUTCDate()}</Link>
                      {(byDay.get(key) ?? []).slice(0, 4).map((e) => <div key={e.id}><Link href={`/calendar/${e.id}`} className="badge info" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{time(e)}{e.title}</Link></div>)}
                      {(byDay.get(key)?.length ?? 0) > 4 && <span className="muted">{t("+{n} more", { n: (byDay.get(key)?.length ?? 0) - 4 })}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
