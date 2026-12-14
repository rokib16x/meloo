import { notFound } from "next/navigation";
import { getBoard, listMetrics, type TileView } from "@modules/dashboards/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { addTileAction, deleteBoardAction, moveTileAction, removeTileAction, updateBoardAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

const fmt = (unit: TileView["unit"], v: string) => (unit === "percent" ? `${Number(v)}%` : unit === "hours" ? `${Number(v)} h` : unit === "count" ? String(Number(v)) : v);

export default async function BoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const { board, tiles } = await getBoard(s, id).catch(() => notFound());
  const manager = await userCan(s, "dashboards.board", "manage");
  const canChange = board.mine || manager;
  const metrics = listMetrics();
  const groups = [...new Set(metrics.map((m) => m.group))];
  const period = (d: number | null) => (d === 7 ? t("Last 7 days") : d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : "");
  const idField = (x: string) => <input type="hidden" name="id" value={x} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Dashboards"), href: "/dashboards" }, { label: board.name }]} />
      {canChange && (
        <details className="card" style={{ marginBottom: 12 }}>
          <summary>{t("Board settings")}</summary>
          <Form action={updateBoardAction} submit={t("Save")} className="inline-row">
            {idField(board.id)}
            <input name="name" defaultValue={board.name} required maxLength={80} aria-label={t("Name")} />
            <label className="inline"><input type="checkbox" name="shared" defaultChecked={board.is_shared} /> {t("Share with everyone")}</label>
          </Form>
          <RowMenu><Form action={deleteBoardAction} submit={t("Delete this board")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField(board.id)}</Form></RowMenu>
        </details>
      )}
      <div className="tile-grid">
        {tiles.map((x, i) => (
          <section key={x.id} className={`card tile ${x.shape === "single" ? "single" : ""}`}>
            <header>
              <b>{x.title || t(x.label)}</b>
              {x.days ? <span className="muted">{period(x.days)}</span> : null}
              {canChange && (
                <span className="tile-tools">
                  {i > 0 && <form action={moveTileAction}>{idField(x.id)}<input type="hidden" name="dir" value="up" /><button aria-label={t("Move up")} title={t("Move up")}>↑</button></form>}
                  {i < tiles.length - 1 && <form action={moveTileAction}>{idField(x.id)}<input type="hidden" name="dir" value="down" /><button aria-label={t("Move down")} title={t("Move down")}>↓</button></form>}
                  <form action={removeTileAction}>{idField(x.id)}<button aria-label={t("Remove tile")} title={t("Remove tile")}>×</button></form>
                </span>
              )}
            </header>
            {x.data.status !== "ok" ? (
              <p className="muted">{x.data.status === "denied" ? t("You don't have access to this.") : t("This app isn't switched on for your company.")}</p>
            ) : x.shape === "single" ? (
              <p className="tile-number">{fmt(x.unit, (x.data.result as { value: string }).value)}</p>
            ) : (() => {
              const rows = (x.data.result as { rows: { label: string; value: string }[] }).rows;
              const max = Math.max(...rows.map((r) => Math.abs(Number(r.value))), 1);
              if (rows.length === 0) return <p className="muted">{t("Nothing to show.")}</p>;
              return x.view === "table" ? (
                <table className="data"><tbody>{rows.map((r) => <tr key={r.label}><td>{r.label === "-" ? t("Not set") : r.label}</td><td className="num" style={{ textAlign: "right" }}>{fmt(x.unit, r.value)}</td></tr>)}</tbody></table>
              ) : (
                <div className="bars">{rows.map((r) => (
                  <div className="brow" key={r.label}><span>{r.label === "-" ? t("Not set") : r.label}</span><span className="bar" style={{ width: `${(Math.abs(Number(r.value)) / max) * 100}%` }} /><span className="num" style={{ textAlign: "right" }}>{fmt(x.unit, r.value)}</span></div>
                ))}</div>
              );
            })()}
          </section>
        ))}
        {tiles.length === 0 && <p className="muted">{t("This board is empty. Add a tile below.")}</p>}
      </div>
      {canChange && (
        <div className="card" style={{ maxWidth: 560, marginTop: 16 }}>
          <h3>{t("Add a tile")}</h3>
          <Form action={addTileAction} submit={t("Add tile")}>
            <input type="hidden" name="boardId" value={board.id} />
            <label>{t("What to show")}<select name="metric" required>{groups.map((g) => <optgroup key={g} label={g}>{metrics.filter((m) => m.group === g).map((m) => <option key={m.key} value={m.key}>{t(m.label)}{m.shape === "single" ? ` (${t("one number")})` : ""}</option>)}</optgroup>)}</select></label>
            <label>{t("Title (optional)")}<input name="title" maxLength={80} /></label>
            <label>{t("Shown as")}<select name="view"><option value="bars">{t("Bars")}</option><option value="table">{t("Table")}</option></select></label>
            <label>{t("Period (where it applies)")}<select name="days" defaultValue=""><option value="">{t("All time")}</option><option value="7">{t("Last 7 days")}</option><option value="30">{t("Last 30 days")}</option><option value="90">{t("Last 90 days")}</option><option value="365">{t("Last 12 months")}</option></select></label>
          </Form>
        </div>
      )}
    </main>
  );
}
