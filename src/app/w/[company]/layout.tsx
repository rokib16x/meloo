import Link from "next/link";
import { loadSite } from "./site";

export const dynamic = "force-dynamic";

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ company: string }> }) {
  const { company } = await params;
  const site = await loadSite(company);
  return (
    <div>
      <header className="topbar"><div className="topbar-main">
        <Link href={`/w/${company}`} className="brand"><span>{site.title}</span></Link>
        <nav className="sections" aria-label="Site">
          {site.menu.map((m) => <Link key={m.slug} href={`/w/${company}/${m.slug}`}>{m.title}</Link>)}
          <Link href={`/w/${company}/blog`}>Blog</Link>
          <Link href={`/w/${company}/contact`}>Contact</Link>
        </nav>
      </div></header>
      {children}
    </div>
  );
}
