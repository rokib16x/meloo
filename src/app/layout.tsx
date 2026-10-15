import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Meloo",
  description: "One simple system for shops, kitchens, pharmacies, warehouses and studios.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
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
            <nav>
              <Link href="/apps">Apps</Link>
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
