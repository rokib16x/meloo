import Link from "next/link";

export interface Stat { label: string; count: number | string; href: string }

const ICONS: [RegExp, string][] = [
  [/document|file|attachment/i, "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"],
  [/invoice|bill|receipt|payslip|payment/i, "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"],
  [/deliver|transfer|stock|shipment|receipts?\b/i, "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9"],
  [/leave|time off|day|absence|holiday/i, "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4"],
  [/hour|time|timesheet|history/i, "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2"],
  [/task|project|milestone/i, "M5 12l4 4 10-10"],
  [/order|sale|purchase|quote|subscription/i, "M3 4h2.500l2 11h10l2-8H7M9 19.500h.01M17 19.500h.01"],
  [/report|skill|direct|people|employee|member/i, "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c.6-3.200 3-5 6-5s5.400 1.800 6 5M17 9.500a2.400 2.400 0 1 0 0-4.800M16.500 14.200c2.400.1 4 1.600 4.500 4.300"],
];
const DEFAULT_ICON = "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6";
const iconFor = (label: string) => ICONS.find(([re]) => re.test(label))?.[1] ?? DEFAULT_ICON;

/** The strip of smart buttons at the top of a record ("2 Invoices", "1 Delivery"): an icon, the name and the count; each one opens the related records. Zero counts are left out unless `always` is set. */
export function StatButtons({ stats, always = false }: { stats: Stat[]; always?: boolean }) {
  const shown = stats.filter((s) => always || Number(s.count) > 0);
  if (!shown.length) return null;
  return (
    <div className="stats">
      {shown.map((s) => (
        <Link key={s.label} href={s.href} className="stat">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconFor(s.label)} /></svg>
          <span><span className="stat-label">{s.label}</span><b>{s.count}</b></span>
        </Link>
      ))}
    </div>
  );
}
