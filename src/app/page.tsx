import Link from "next/link";
import { redirect } from "next/navigation";
import { currentSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { visibleMenus } from "@/platform/security/authorize";
import { APP_NAV, FALLBACK } from "./ui/nav";
import { AppIcon } from "./ui/icons";
import { HeroSceneLazy } from "./ui/hero-scene-lazy";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await currentSession();
  if (!session) {
    return (
      <>
        <HeroSceneLazy />
        <main className="hero">
          <h1>Everything connects.</h1>
          <p className="lead">Meloo is one simple system for shops, kitchens, pharmacies, warehouses and studios. Switch on the features you need; leave the rest off.</p>
          <p><Link className="btn lg" href="/login">Sign in</Link></p>
        </main>
      </>
    );
  }
  if (session.mustChangePassword) redirect("/account/password");
  const menus = (await withTenant(session.tenantId, (tx) => visibleMenus(tx, session))).filter((m) => m.route && APP_NAV[m.route]);
  return (
    <main>
      {menus.length === 0 ? (
        <p className="note">You don&apos;t have access to any apps yet. Ask an administrator to give you a role.</p>
      ) : (
        <div className="home">
          {menus.map((m) => {
            const n = APP_NAV[m.route!] ?? FALLBACK;
            return (
              <Link key={m.key} href={m.route!} className="tile big">
                <AppIcon name={n.icon} size={72} />
                <span>{m.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
