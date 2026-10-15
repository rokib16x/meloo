import Link from "next/link";
import { requireSession } from "@/platform/auth/next";

export default async function ImportsLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      <nav className="toolbar" aria-label="Imports">
        <Link href="/imports">Letters of credit</Link>
        <Link href="/imports/costs">Landed costs</Link>
      </nav>
      {children}
    </div>
  );
}
