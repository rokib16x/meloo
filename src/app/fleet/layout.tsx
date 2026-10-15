import Link from "next/link";
import { requireSession } from "@/platform/auth/next";

export default async function FleetLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      <nav className="toolbar" aria-label="Fleet">
        <Link href="/fleet">Vans and profit</Link>
        <Link href="/fleet/trips">Trips</Link>
        <Link href="/fleet/crew">Crew pay</Link>
      </nav>
      {children}
    </div>
  );
}
