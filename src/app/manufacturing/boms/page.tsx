import Link from "next/link";
import { listBoms } from "@modules/manufacturing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { parseSearch, type SearchSpec } from "../../ui/kit/search";

export const dynamic = "force-dynamic";
const PAGE = 25;

export default async function Boms({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = { filters: [{ key: "off", label: t("Include switched off"), group: "state" }], groupBy: [], views: ["list"] };
  const state = parseSearch(spec, await searchParams);
  const [{ rows, total }, canAdd] = await Promise.all([orNotFound(listBoms(s, { q: state.q, includeInactive: state.filters.includes("off"), page: state.page, pageSize: PAGE })), userCan(s, "manufacturing.bom", "create")]);
  const base = "/manufacturing/boms";
  const showCost = rows.some((r) => r.cost !== null);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Bills of materials") }]} actions={canAdd && <Link className="btn" href="/manufacturing/boms/new">{t("New bill of materials")}</Link>}
        search={{ base, spec, state, placeholder: t("Search by name or product") }} pager={{ base, state, total, pageSize: PAGE }} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Makes")}</th><th style={{ textAlign: "right" }}>{t("Parts")}</th>{showCost && <th style={{ textAlign: "right" }}>{t("Cost each")}</th>}</tr></thead>
        <tbody>
          {rows.map((b) => <tr key={b.id}><td><Link href={`/manufacturing/boms/${b.id}`}>{b.name}</Link> <span className="muted">{b.number}</span> {!b.is_active && <span className="badge">{t("off")}</span>}</td><td>{Number(b.qty_produced)} × {b.product_name} <span className="muted">{b.sku}</span></td><td className="num" style={{ textAlign: "right" }}>{b.lines}</td>{showCost && <td className="num" style={{ textAlign: "right" }}>{b.cost}</td>}</tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No bills of materials yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
