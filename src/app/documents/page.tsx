import Link from "next/link";
import { documentTags, listDocuments, listFolders } from "@modules/documents/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { parseSearch, type SearchSpec } from "../ui/kit/search";
import { when } from "../ui/time";

export const dynamic = "force-dynamic";
const PAGE = 25;
const size = (n: number | null) => (n === null ? "" : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = { filters: [{ key: "mine", label: t("Mine"), group: "who" }], groupBy: [], views: ["list"] };
  const state = parseSearch(spec, raw);
  const folderId = typeof raw.folder === "string" ? raw.folder : undefined;
  const tag = typeof raw.tag === "string" ? raw.tag : undefined;
  const [folders, tags, canAdd] = await orNotFound(Promise.all([listFolders(s), documentTags(s), userCan(s, "documents.document", "create")]));
  const list = await orNotFound(listDocuments(s, { q: state.q, folderId, tag, mine: state.filters.includes("mine"), page: state.page, pageSize: PAGE }));
  const base = "/documents";
  const current = folders.find((f) => f.id === folderId);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Documents"), href: base }, ...(current ? [{ label: current.path }] : []), ...(tag ? [{ label: `#${tag}` }] : [])]} actions={canAdd && <Link className="btn" href={`/documents/new${folderId ? `?folder=${folderId}` : ""}`}>{t("New document")}</Link>}
        search={{ base, spec, state, placeholder: t("Search names, tags, file names") }} pager={{ base, state, total: list.total, pageSize: PAGE }} />
      <div className="doc-layout">
        <nav className="card doc-side" aria-label={t("Folders")}>
          <Link href={base} className={!folderId && !tag ? "on" : ""}>{t("All documents")}</Link>
          {folders.map((f) => <Link key={f.id} href={`${base}?folder=${f.id}`} className={f.id === folderId ? "on" : ""} style={{ paddingLeft: 8 + f.depth * 14 }}>{f.name} <span className="muted">{f.documents}</span></Link>)}
          {tags.length > 0 && <h4>{t("Tags")}</h4>}
          {tags.map((x) => <Link key={x.tag} href={`${base}?tag=${encodeURIComponent(x.tag)}`} className={x.tag === tag ? "on" : ""}>#{x.tag} <span className="muted">{x.n}</span></Link>)}
        </nav>
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Name")}</th><th>{t("Folder")}</th><th>{t("Latest file")}</th><th>{t("Owner")}</th><th>{t("Changed")}</th></tr></thead>
          <tbody>
            {list.rows.map((d) => (
              <tr key={d.id}>
                <td><Link href={`/documents/${d.id}`}>{d.name}</Link> {d.tags.map((x) => <span className="badge" key={x}>{x}</span>)}</td><td>{d.folder_name ?? ""}</td>
                <td>{d.file_id ? <a href={`/api/files/${d.file_id}`} target="_blank" rel="noreferrer">{d.file_name}</a> : <span className="muted">{t("No file yet")}</span>} <span className="muted">{size(d.file_size)}{d.versions > 1 ? ` · ${t("{n} versions", { n: d.versions })}` : ""}</span></td>
                <td>{d.owner_name ?? ""}</td><td>{when(d.updated_at)}</td>
              </tr>
            ))}
            {list.rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No documents here.")}</td></tr>}
          </tbody>
        </table></div>
      </div>
    </main>
  );
}
