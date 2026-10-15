import Link from "next/link";
import { requireSession } from "@/platform/auth/next";

export default async function AccountingLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      <nav className="toolbar" aria-label="Accounting">
        <Link href="/accounting">Overview</Link>
        <Link href="/accounting/entries">Journal entries</Link>
        <Link href="/accounting/accounts">Accounts</Link>
        <Link href="/accounting/reports/trial-balance">Trial balance</Link>
        <Link href="/accounting/reports/profit-loss">Profit and loss</Link>
        <Link href="/accounting/reports/balance-sheet">Balance sheet</Link>
        <Link href="/accounting/reports/ledger">Ledger</Link>
        <Link href="/accounting/settings">Settings</Link>
      </nav>
      {children}
    </div>
  );
}
