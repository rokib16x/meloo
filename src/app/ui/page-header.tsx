import Link from "next/link";
import { PrintButton } from "./print-button";

export interface Step {
  key: string;
  label: string;
}

/** ERP-style status bar: the steps a document goes through, with the current one lit. A cancelled document shows a single red step. */
export function StatusBar({ steps, current, cancelled }: { steps: Step[]; current: string; cancelled?: boolean }) {
  const at = steps.findIndex((s) => s.key === current);
  return (
    <ol className="statusbar" aria-label="Status">
      {cancelled ? (
        <li className="cancelled" aria-current="step">Cancelled</li>
      ) : (
        steps.map((s, i) => (
          <li key={s.key} className={i < at ? "past" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{s.label}</li>
        ))
      )}
    </ol>
  );
}

/** Top of every record page: breadcrumb, title, a line of facts, the status bar on the right, and the action buttons underneath. */
export function PageHeader({
  back,
  title,
  sub,
  status,
  printable,
  children,
}: {
  back?: { href: string; label: string };
  title: React.ReactNode;
  sub?: React.ReactNode;
  status?: React.ReactNode;
  /** Show a Print / save as PDF button (documents like receipts, invoices and quotations). */
  printable?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <header className="page-head">
      {back && <nav className="crumbs" aria-label="Breadcrumb"><Link href={back.href}>← {back.label}</Link></nav>}
      <div className="page-head-row">
        <div>
          <h1>{title}</h1>
          {sub && <p className="lead">{sub}</p>}
        </div>
        {status}
      </div>
      {printable && <div className="actions no-print"><PrintButton /></div>}
      {children && <div className="actions">{children}</div>}
    </header>
  );
}
