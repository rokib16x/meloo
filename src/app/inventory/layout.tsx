import Link from "next/link";
import { requireSession } from "@/platform/auth/next";

export default async function InventoryLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      <nav className="toolbar" aria-label="Inventory">
        <Link href="/inventory">Stock</Link>
        <Link href="/inventory/receive">Receive</Link>
        <Link href="/inventory/move">Issue / move / count</Link>
        <Link href="/inventory/history">History</Link>
        <Link href="/inventory/expiry">Expiry</Link>
        <Link href="/inventory/valuation">Value</Link>
        <Link href="/inventory/locations">Locations</Link>
      </nav>
      {children}
    </div>
  );
}
