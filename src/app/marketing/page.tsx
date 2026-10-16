import Link from "next/link";
import { listCampaigns, listLists } from "@modules/marketing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { saveCampaignAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function MarketingPage() {
  const s = await requireSession();
  const t = await getT();
  const [campaigns, lists, canAdd] = await orNotFound(Promise.all([listCampaigns(s), listLists(s), userCan(s, "marketing.campaign", "create")]));
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Campaigns") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Campaign")}</th><th>{t("List")}</th><th>{t("Status")}</th><th style={right}>{t("Sent")}</th><th style={right}>{t("Opened")}</th></tr></thead>
        <tbody>
          {campaigns.map((c) => <tr key={c.id}><td><Link href={`/marketing/${c.id}`}>{c.name}</Link></td><td>{c.list_name}</td><td>{c.status === "sent" ? <span className="badge ok">{t("Sent")}</span> : <span className="badge info">{t("Draft")}</span>}</td><td className="num" style={right}>{c.sent || ""}</td><td className="num" style={right}>{c.sent ? `${c.opened} (${Math.round((c.opened * 100) / c.sent)}%)` : ""}</td></tr>)}
          {campaigns.length === 0 && <tr><td colSpan={5} className="muted">{t("No campaigns yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canAdd && lists.length > 0 && (
        <div className="card"><h3>{t("New campaign")}</h3><Form action={saveCampaignAction} submit={t("Create draft")}>
          <label>{t("Name")}<input name="name" required maxLength={120} /></label>
          <label>{t("Send to")}<select name="listId">{lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.subscribers})</option>)}</select></label>
          <label>{t("Subject")}<input name="subject" required maxLength={200} /></label>
          <label>{t("Message")}<textarea name="body" rows={6} required maxLength={20000} placeholder={t("Hello {name}, …")} /></label>
        </Form></div>
      )}
      {lists.length === 0 && <p className="muted">{t("Make a mailing list first (Mailing lists).")}</p>}
    </main>
  );
}
