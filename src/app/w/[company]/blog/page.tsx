import Link from "next/link";
import { publicPosts } from "@modules/website/service";
import { getT } from "@/i18n/server";
import { loadSite } from "../site";

export const dynamic = "force-dynamic";

export default async function BlogPage({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const site = await loadSite(company);
  const t = await getT();
  const posts = await publicPosts(site.tenantId);
  return (
    <main style={{ maxWidth: 760 }}>
      <h1>{t("Blog")}</h1>
      {posts.map((p) => <article key={p.slug} className="card"><h2><Link href={`/w/${company}/blog/${p.slug}`}>{p.title}</Link></h2><p className="muted">{p.published_at.slice(0, 10)}</p>{p.summary && <p>{p.summary}</p>}</article>)}
      {posts.length === 0 && <p className="muted">{t("Nothing here yet.")}</p>}
    </main>
  );
}
