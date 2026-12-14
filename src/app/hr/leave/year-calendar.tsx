import Link from "next/link";
import { getT } from "@/i18n/server";
import { leaveColor } from "./colors";

export interface CalLeave { id: string; date_from: string; date_to: string; state: string; color: number; type_name: string }
export interface CalMark { from: string; to: string; name: string }

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/**
 * Twelve small months. A day of approved time off is filled with its kind's colour, a request still waiting is striped,
 * a refused one is outlined. Weekends are shaded, public holidays and mandatory days are marked.
 */
export async function YearCalendar({ year, leaves, holidays, mandatory, weekend, months = 12, startMonth = 0 }: {
  year: number; leaves: CalLeave[]; holidays: CalMark[]; mandatory: CalMark[]; weekend: number[]; months?: number; startMonth?: number;
}) {
  const t = await getT();
  const MONTHS = [t("January"), t("February"), t("March"), t("April"), t("May"), t("June"), t("July"), t("August"), t("September"), t("October"), t("November"), t("December")];
  const DOW = [t("Su"), t("Mo"), t("Tu"), t("We"), t("Th"), t("Fr"), t("Sa")];
  const today = new Date().toISOString().slice(0, 10);
  const inMark = (day: string, list: CalMark[]) => list.find((m) => m.from <= day && m.to >= day);
  const leaveOn = (day: string) => {
    const on = leaves.filter((l) => l.date_from <= day && l.date_to >= day);
    return on.find((l) => l.state === "approved") ?? on.find((l) => l.state === "requested" || l.state === "second") ?? on.find((l) => l.state === "refused");
  };
  return (
    <div className="ycal">
      {Array.from({ length: months }, (_, k) => {
        const m = (startMonth + k) % 12;
        const y = year + Math.floor((startMonth + k) / 12);
        const first = new Date(Date.UTC(y, m, 1)).getUTCDay();
        const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
        return (
          <section className="ycal-m" key={`${y}-${m}`} aria-label={`${MONTHS[m]} ${y}`}>
            <h4>{MONTHS[m]} {y !== year ? y : ""}</h4>
            <div className="ycal-g" role="grid">
              {DOW.map((d) => <span className="ycal-h" key={d} aria-hidden="true">{d}</span>)}
              {Array.from({ length: first }, (_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: days }, (_, i) => {
                const day = iso(y, m, i + 1);
                const l = leaveOn(day);
                const hol = inMark(day, holidays);
                const man = inMark(day, mandatory);
                const off = weekend.includes(new Date(Date.UTC(y, m, i + 1)).getUTCDay());
                const cls = ["ycal-d", off && "off", hol && "hol", man && "man", day === today && "today", l && `lv ${l.state === "approved" ? "ok" : l.state === "refused" ? "no" : "wait"}`].filter(Boolean).join(" ");
                const title = [l ? `${l.type_name}` : "", hol?.name ?? "", man ? t("Mandatory day: {name}", { name: man.name }) : ""].filter(Boolean).join(" · ") || undefined;
                const body = <>{i + 1}</>;
                return l ? (
                  <Link key={day} href={`/hr/leave/${l.id}`} className={cls} style={{ "--lc": leaveColor(l.color) } as React.CSSProperties} title={title}>{body}</Link>
                ) : (
                  <span key={day} className={cls} title={title}>{body}</span>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
