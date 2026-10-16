import Link from "next/link";
import { articleTree, favouriteArticles, searchArticles } from "@modules/knowledge/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { parseSearch, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = { filters: [], groupBy: [], views: ["list"] };
  const state = parseSearch(spec, await searchParams);
  const [tree, favs, found, canAdd] = await orNotFound(Promise.all([articleTree(s), favouriteArticles(s), searchArticles(s, state.q), userCan(s, "knowledge.article", "create")]));
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Knowledge") }]} actions={canAdd && <Link className="btn" href="/knowledge/new">{t("New article")}</Link>} search={{ base: "/knowledge", spec, state, placeholder: t("Search articles") }} />
      {state.q ? (
        <div className="card">
          <h3>{t("Results for “{q}”", { q: state.q })}</h3>
          <ul className="plain">{found.map((x) => <li key={x.id}><Link href={`/knowledge/${x.id}`}>{x.title}</Link>{!x.is_published && <span className="badge">{t("Draft")}</span>}<br /><span className="muted">{x.snippet}</span></li>)}</ul>
          {found.length === 0 && <p className="muted">{t("Nothing matches.")}</p>}
        </div>
      ) : (
        <>
          {favs.length > 0 && <div className="card"><h3>{t("Favourites")}</h3><ul className="plain">{favs.map((x) => <li key={x.id}><Link href={`/knowledge/${x.id}`}>{x.title}</Link></li>)}</ul></div>}
          <div className="card">
            <h3>{t("All articles")}</h3>
            <ul className="plain">{tree.map((n) => <li key={n.id} style={{ paddingLeft: n.depth * 18 }}><Link href={`/knowledge/${n.id}`}>{n.title}</Link>{!n.is_published && <span className="badge">{t("Draft")}</span>}</li>)}</ul>
            {tree.length === 0 && <p className="muted">{t("No articles yet.")}</p>}
          </div>
        </>
      )}
    </main>
  );
}
