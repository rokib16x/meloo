import { getT } from "@/i18n/server";
import { groupDigits as g } from "../format";

export interface PivotCell { row: string | null; col: string | null; count: number; total: string }

/**
 * A cross-tab of figures the database has already added up. A cell with no row (or no column) is that column's (or row's) total, and
 * one with neither is the grand total. Rows are ordered by their total, largest first; columns by name.
 */
export async function Pivot({ cells, rowLabel, colLabel, nameOf, countLabel }: { cells: PivotCell[]; rowLabel: string; colLabel: string; nameOf?: (axis: "row" | "col", key: string) => string; /** Tooltip for a cell's count, with {n}; "{n} orders" by default. */ countLabel?: string }) {
  const t = await getT();
  const name = (axis: "row" | "col", k: string) => nameOf?.(axis, k) ?? k;
  const body = cells.filter((c) => c.row !== null && c.col !== null);
  const rowTotal = new Map(cells.filter((c) => c.row !== null && c.col === null).map((c) => [c.row!, c]));
  const colTotal = new Map(cells.filter((c) => c.row === null && c.col !== null).map((c) => [c.col!, c]));
  const grand = cells.find((c) => c.row === null && c.col === null);
  const rows = [...rowTotal.keys()].sort((a, b) => Number(rowTotal.get(b)!.total) - Number(rowTotal.get(a)!.total));
  const cols = [...colTotal.keys()].sort();
  const at = new Map(body.map((c) => [`${c.row}\u0000${c.col}`, c]));
  if (!rows.length) return <p className="muted">{t("Nothing matches.")}</p>;
  return (
    <div className="scroll"><table className="data pivot">
      <thead><tr><th>{rowLabel} / {colLabel}</th>{cols.map((c) => <th key={c} className="num">{name("col", c)}</th>)}<th className="num">{t("Total")}</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r}>
            <th scope="row">{name("row", r)}</th>
            {cols.map((c) => { const x = at.get(`${r}\u0000${c}`); return <td key={c} className="num" title={x ? (countLabel ? countLabel.replace("{n}", String(x.count)) : t("{n} orders", { n: x.count })) : undefined}>{g(x?.total)}</td>; })}
            <td className="num"><b>{g(rowTotal.get(r)!.total)}</b></td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><th scope="row">{t("Total")}</th>{cols.map((c) => <td key={c} className="num"><b>{g(colTotal.get(c)!.total)}</b></td>)}<td className="num"><b>{g(grand?.total ?? "0.00")}</b></td></tr></tfoot>
    </table></div>
  );
}
