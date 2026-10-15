import Link from "next/link";
import { getT } from "@/i18n/server";
import { redirect } from "next/navigation";
import { currentSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { visibleMenus } from "@/platform/security/authorize";
import { userHasGroup } from "@/platform/auth/next";
import { APP_NAV, FALLBACK } from "./ui/nav";
import { AppIcon } from "./ui/icons";
import { overviewFor } from "@modules/base/overview";
import { HeroSceneLazy } from "./ui/hero-scene-lazy";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await currentSession();
  const t = await getT();
  if (!session) {
    return (
      <>
        <HeroSceneLazy />
        <main className="hero">
          <h1>{t("Everything connects.")}</h1>
          <p className="lead">{t("Meloo is one simple system for shops, kitchens, pharmacies, warehouses and studios. Switch on the features you need; leave the rest off.")}</p>
          <p><Link className="btn lg" href="/login">{t("Sign in")}</Link></p>
        </main>
      </>
    );
  }
  if (session.mustChangePassword) redirect("/account/password");
  const menus = (await withTenant(session.tenantId, (tx) => visibleMenus(tx, session))).filter((m) => m.route && APP_NAV[m.route]);
  // A brand-new company has nothing switched on yet: offer to set it up for its kind of business.
  const onlyAdmin = menus.every((m) => m.route === "/apps" || m.route === "/settings");
  const figures = onlyAdmin ? [] : await overviewFor(session).catch(() => []);
  const canSetUp = onlyAdmin && (await userHasGroup(session, "base.apps_admin"));
  return (
    <main>
      {canSetUp && (
        <section className="card setup-banner">
          <h3>{t("Welcome. What kind of business is this?")}</h3>
          <p className="lead">{t("Pick a restaurant, shop, pharmacy, chain, interior company and more, and Meloo switches on the right apps and roles, with sample data if you like.")}</p>
          <p><Link className="btn lg" href="/apps/bundles">{t("Set up my business")}</Link></p>
        </section>
      )}
      {figures.length > 0 && (
        <section className="figures" aria-label={t("Overview")}>
          {figures.map((f) => (
            <Link key={f.key} href={f.href} className={`figure ${f.tone ?? ""}`}>
              <span className="muted">{t(f.label)}</span>
              <strong className="num">{f.value}</strong>
            </Link>
          ))}
        </section>
      )}
      {menus.length === 0 ? (
        <p className="note">{t("You don't have access to any apps yet. Ask an administrator to give you a role.")}</p>
      ) : (
        <div className="home">
          {menus.map((m) => {
            const n = APP_NAV[m.route!] ?? FALLBACK;
            return (
              <Link key={m.key} href={m.route!} className="tile big">
                <AppIcon name={n.icon} size={72} />
                <span>{t(m.label)}</span>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
