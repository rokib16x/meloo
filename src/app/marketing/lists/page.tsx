import Link from "next/link";
import { listLists } from "@modules/marketing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { saveListAction } from "../actions";
import { AddDialog } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function ListsPage() {
  const s = await requireSession();
  const t = await getT();
  const [lists, canAdd] = await orNotFound(Promise.all([listLists(s), userCan(s, "marketing.list", "create")]));
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Campaigns"), href: "/marketing" }, { label: t("Mailing lists") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("List")}</th><th style={right}>{t("Subscribed")}</th><th style={right}>{t("Unsubscribed")}</th></tr></thead>
        <tbody>
          {lists.map((l) => <tr key={l.id}><td><Link href={`/marketing/lists/${l.id}`}>{l.name}</Link></td><td className="num" style={right}>{l.subscribers}</td><td className="num" style={right}>{l.unsubscribed}</td></tr>)}
          {lists.length === 0 && <tr><td colSpan={3} className="muted">{t("No lists yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canAdd && <AddDialog title={t("Add a list")} trigger={t("New")} where="top"><Form action={saveListAction} submit={t("Add a list")}><label>{t("Name")}<input name="name" required maxLength={80} /></label></Form></AddDialog>}
    </main>
  );
}
