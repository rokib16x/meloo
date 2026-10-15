import type { Metadata } from "next";
import Link from "next/link";
import { currentSession, userHasGroup } from "@/platform/auth/next";
import { logoutAction } from "./login/actions";
import "./globals.css";

export const metadata: Metadata = {
  title: "Meloo",
  description: "One simple system for shops, kitchens, pharmacies, warehouses and studios.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await currentSession();
  const isAppsAdmin = session ? await userHasGroup(session, "base.apps_admin") : false;
  const isSettingsUser = session
    ? (await userHasGroup(session, "base.security_admin")) || (await userHasGroup(session, "base.org_admin"))
    : false;
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;800&family=Hind+Siliguri:wght@400;600&display=swap"
        />
      </head>
      <body>
        <div className="shell">
          <header className="bar">
            <Link href="/" aria-label="Meloo home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="logo-light" src="/brand/meloo-lockup.svg" alt="Meloo" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="logo-dark" src="/brand/meloo-lockup-white.svg" alt="" aria-hidden="true" />
            </Link>
            <nav className="nav">
              {isAppsAdmin && <Link href="/apps">Apps</Link>}
              {isSettingsUser && <Link href="/settings">Settings</Link>}
              {session && <Link href="/account/password">Account</Link>}
              {session ? (
                <form action={logoutAction} style={{ display: "inline" }}>
                  <span className="muted">{session.name}</span>
                  <button className="btn ghost small" type="submit">
                    Sign out
                  </button>
                </form>
              ) : (
                <Link href="/login">Sign in</Link>
              )}
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
