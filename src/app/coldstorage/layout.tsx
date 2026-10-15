import Link from "next/link";
import { requireSession } from "@/platform/auth/next";

export default async function ColdLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      <nav className="toolbar" aria-label="Cold storage">
        <Link href="/coldstorage">Contracts</Link>
        <Link href="/coldstorage/income">Income per client</Link>
      </nav>
      {children}
    </div>
  );
}
