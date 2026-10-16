import Link from "next/link";

export interface Stat { label: string; count: number | string; href: string }

/** The row of counters at the top of a record ("2 Invoices", "1 Delivery"): each one opens the related records. Zero counts are left out unless `always` is set. */
export function StatButtons({ stats, always = false }: { stats: Stat[]; always?: boolean }) {
  const shown = stats.filter((s) => always || Number(s.count) > 0);
  if (!shown.length) return null;
  return (
    <div className="stats">
      {shown.map((s) => (
        <Link key={s.label} href={s.href} className="stat"><b>{s.count}</b><span>{s.label}</span></Link>
      ))}
    </div>
  );
}
