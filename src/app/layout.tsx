import type { Metadata } from "next";
import { Suspense } from "react";
import { currentSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { visibleMenus } from "@/platform/security/authorize";
import { catalogue } from "@modules/index";
import { myActivities } from "@/platform/records/chatter";
import { logoutAction } from "./login/actions";
import { catalogFor } from "@/i18n";
import { I18nProvider } from "@/i18n/client";
import { getLocale } from "@/i18n/server";
import { RegisterSw } from "./ui/register-sw";
import { APPEARANCE_BOOT, THEME_BOOT } from "./ui/appearance";
import { APP_NAV } from "./ui/nav";
import { Navbar, type NavApp } from "./ui/navbar";
import "./globals.css";
import "./workspace.css";

export const metadata: Metadata = {
  title: "Meloo",
  description: "One simple system for shops, kitchens, pharmacies, warehouses and studios.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await currentSession();
  const locale = await getLocale();
  const signedIn = !!session && !session.mustChangePassword;
  const menus = signedIn ? await withTenant(session.tenantId, (tx) => visibleMenus(tx, session)) : [];
  const activities = signedIn ? await myActivities(session, catalogue, "mine").then((r) => r.length).catch(() => 0) : 0;
  const apps: NavApp[] = menus.filter((m) => m.route && APP_NAV[m.route]).map((m) => ({ key: m.key, label: m.label, route: m.route! }));
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT + APPEARANCE_BOOT }} />
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="" />
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700,900&display=swap" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600&family=Familjen+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;700&display=swap" />
      </head>
      <body suppressHydrationWarning data-app={signedIn ? "" : undefined}>
        <I18nProvider locale={locale} messages={catalogFor(locale)}>
          <Suspense fallback={<header className="topbar" />}>
            <Navbar apps={apps} user={signedIn ? session.name : null} signOut={logoutAction} activities={activities} />
          </Suspense>
          <div className="shell">{children}</div>
          <RegisterSw />
        </I18nProvider>
      </body>
    </html>
  );
}
