import Link from "next/link";
import { groupDigits } from "../format";

export interface Figure { label: string; value: string; href?: string; /** Colours the value: bad for late items. */ tone?: "bad" | "ok" | "warn" }

const row = (f: Figure, key: string | number) => (
  <div className="fig" key={key}>
    {f.href ? <Link href={f.href}>{f.label}</Link> : <span>{f.label}</span>}
    <b className={f.tone ?? ""}>{groupDigits(f.value)}</b>
  </div>
);

/** A strip of big figures across the top of an app's home ("Invoices 85,457", "Cash 2,592"). Each one can open its list. */
export function KpiStrip({ items }: { items: Figure[] }) {
  return (
    <div className="kpis">
      {items.map((k, i) => {
        const inner = <><span>{k.label}</span><b className={k.tone ?? ""}>{groupDigits(k.value)}</b></>;
        return k.href ? <Link key={i} href={k.href} className="kpi">{inner}</Link> : <div key={i} className="kpi">{inner}</div>;
      })}
    </div>
  );
}

/** Tiny bars drawn from numbers the service already added up; `values` are plain magnitudes, never money arithmetic. With `axis`, month names run under the bars. */
export function MiniBars({ bars, axis = false }: { bars: { label: string; value: number }[]; axis?: boolean }) {
  const max = Math.max(...bars.map((b) => b.value), 0) || 1;
  const w = 100 / Math.max(bars.length, 1);
  return (
    <div className={`minichart${axis ? " axis" : ""}`}>
      <svg className="minibars" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={bars.map((b) => `${b.label} ${b.value}`).join(", ")}>
        {bars.map((b, i) => <rect key={i} x={i * w + w * 0.15} width={w * 0.7} y={40 - (b.value / max) * 38} height={Math.max((b.value / max) * 38, b.value > 0 ? 1 : 0)} rx="1" />)}
      </svg>
      {axis && <div className="minibars-axis" aria-hidden>{bars.map((b, i) => <span key={i}>{b.label}</span>)}</div>}
    </div>
  );
}

/** One card of an app's home: a title, the main button, a few linked figures and an optional chart. */
export function DashboardCard({ title, titleHref, primary, secondary, figures = [], bars, axis = false, note, accent = false }: {
  title: string;
  /** The title opens the card's list. */
  titleHref?: string;
  primary?: { label: string; href: string };
  /** A second, outlined button beside the main one. */
  secondary?: { label: string; href: string };
  figures?: Figure[];
  bars?: { label: string; value: number }[];
  /** Month names under the bars. */
  axis?: boolean;
  note?: string;
  accent?: boolean;
}) {
  return (
    <section className={`dcard${accent ? " accent" : ""}`}>
      <h3>{titleHref ? <Link href={titleHref}>{title}</Link> : title}</h3>
      {note && <p className="muted">{note}</p>}
      <div className="dcard-body">
        {(primary || secondary) && (
          <div className="dcard-actions">
            {primary && <Link href={primary.href} className="btn">{primary.label}</Link>}
            {secondary && <Link href={secondary.href} className="btn ghost">{secondary.label}</Link>}
          </div>
        )}
        {figures.length > 0 && <div className="figs">{figures.map(row)}</div>}
      </div>
      {bars && bars.length > 0 && <MiniBars bars={bars} axis={axis} />}
    </section>
  );
}

export function DashboardGrid({ children }: { children: React.ReactNode }) {
  return <div className="dgrid">{children}</div>;
}

/** Clickable counts and a "this period against the last" box above a list. */
export function ListBanner({ tiles, kpis }: { tiles: { label: string; count: number; href: string; tone: "warn" | "info" | "ok" }[]; kpis?: { label: string; value: string; change?: string | null }[] }) {
  return (
    <div className="banner">
      <div className="tiles">
        {tiles.map((x) => <Link key={x.label} href={x.href} className={`tile-b ${x.tone}`}><b>{x.count}</b><span>{x.label}</span></Link>)}
      </div>
      {kpis && (
        <div className="kbox">
          {kpis.map((k) => (
            <div key={k.label}><span>{k.label}</span><b>{groupDigits(k.value)}</b>{k.change != null && <em className={Number(k.change) >= 0 ? "up" : "down"}>{Number(k.change) >= 0 ? "+" : ""}{k.change}%</em>}</div>
          ))}
        </div>
      )}
    </div>
  );
}
