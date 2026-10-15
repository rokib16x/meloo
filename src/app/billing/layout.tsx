import Link from "next/link";
import { requireSession } from "@/platform/auth/next";

export default async function BillingLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      <nav className="toolbar" aria-label="Invoicing">
        <Link href="/billing?type=customer">Customer invoices</Link>
        <Link href="/billing?type=supplier">Supplier bills</Link>
        <Link href="/billing/payments">Payments</Link>
        <Link href="/billing/reports/aged">Who owes whom</Link>
        <Link href="/billing/reports/vat">VAT</Link>
      </nav>
      {children}
    </div>
  );
}
