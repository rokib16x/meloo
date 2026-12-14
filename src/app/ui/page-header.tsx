import Link from "next/link";
import { getT } from "@/i18n/server";
import { PrintButton } from "./print-button";

export interface Step {
  key: string;
  label: string;
  /** Makes the step a link (a screen or filtered list for that stage). */
  href?: string;
}

/** ERP-style status bar: the steps a document goes through, with the current one lit. A cancelled document shows a single red step. */
export async function StatusBar({ steps, current, cancelled, cancelledLabel }: { steps: Step[]; current: string; cancelled?: boolean; /** Already translated; "Cancelled" when left out. */ cancelledLabel?: string }) {
  const t = await getT();
  const at = steps.findIndex((s) => s.key === current);
  return (
    <ol className="statusbar" aria-label={t("Status")}>
      {cancelled ? (
        <li className="cancelled" aria-current="step">{cancelledLabel ?? t("Cancelled")}</li>
      ) : (
        steps.map((s, i) => (
          <li key={s.key} className={i < at ? "past" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{s.href ? <Link href={s.href}>{t(s.label)}</Link> : t(s.label)}</li>
        ))
      )}
    </ol>
  );
}

/** Top of every record page: breadcrumb, title, a line of facts, the status bar on the right, and the action buttons underneath. */
export async function PageHeader({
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
  const t = await getT();
  return (
    <header className="page-head">
      {back && <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href={back.href}>← {back.label}</Link></nav>}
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
