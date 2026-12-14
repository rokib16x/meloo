import Link from "next/link";
import { listBoards } from "@modules/dashboards/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { createBoardAction } from "./actions";
import { AddDialog } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function DashboardsPage() {
  const s = await requireSession();
  const t = await getT();
  const boards = await orNotFound(listBoards(s));
  const mine = boards.filter((b) => b.mine);
  const shared = boards.filter((b) => !b.mine);
  const card = (b: (typeof boards)[number]) => (
    <Link key={b.id} href={`/dashboards/${b.id}`} className="card board-card">
      <b>{b.name}</b>
      <span className="muted">{t("{n} tiles", { n: b.tiles })}{b.is_shared ? ` · ${t("shared")}` : ""}{!b.mine ? ` · ${b.owner_name}` : ""}</span>
    </Link>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Dashboards") }]} />
      <p className="lead">{t("Put the numbers you look at every day on one page. Each tile shows a measure from one of your apps, read live.")}</p>
      <h2>{t("My boards")}</h2>
      <div className="board-grid">{mine.map(card)}{mine.length === 0 && <p className="muted">{t("You have no boards yet. Make one below.")}</p>}</div>
      {shared.length > 0 && <><h2>{t("Shared with everyone")}</h2><div className="board-grid">{shared.map(card)}</div></>}
      <AddDialog title={t("Create a board")} trigger={t("New")} where="top">
        <Form action={createBoardAction} submit={t("Create a board")}>
          <label>{t("Name")}<input name="name" required maxLength={80} placeholder={t("Morning check")} /></label>
          <label className="inline"><input type="checkbox" name="shared" /> {t("Share with everyone")}</label>
        </Form>
      </AddDialog>
    </main>
  );
}
