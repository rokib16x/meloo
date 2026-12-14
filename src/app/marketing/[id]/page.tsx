import { notFound } from "next/navigation";
import { getCampaign, listLists } from "@modules/marketing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { StatButtons } from "../../ui/kit/stat-buttons";
import { deleteCampaignAction, saveCampaignAction, sendCampaignAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const c = await getCampaign(s, id).catch(() => notFound());
  const [lists, canSend, canDelete, canWrite] = await Promise.all([listLists(s), userCan(s, "marketing.campaign", "send"), userCan(s, "marketing.campaign", "delete"), userCan(s, "marketing.campaign", "write")]);
  const idField = <input type="hidden" name="id" value={c.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Campaigns"), href: "/marketing" }, { label: c.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canSend && c.status === "draft" && <Form action={sendCampaignAction} submit={t("Send to {list}", { list: c.list_name })} className="">{idField}</Form>}
          {canDelete && <RowMenu><Form action={deleteCampaignAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div>{c.status === "sent" ? <span className="badge ok">{t("Sent")}</span> : <span className="badge info">{t("Draft")}</span>}</div>
      </ControlPanel>
      {c.status === "sent" && <StatButtons always stats={[{ label: t("Sent"), count: c.sent, href: "#" }, { label: t("Opened"), count: c.sent ? `${c.opened} (${Math.round((c.opened * 100) / c.sent)}%)` : "0", href: "#" }]} />}
      {canWrite && c.status === "draft" ? (
        <div className="card"><Form action={saveCampaignAction} submit={t("Save")}>{idField}
          <label>{t("Name")}<input name="name" required maxLength={120} defaultValue={c.name} /></label>
          <label>{t("Send to")}<select name="listId" defaultValue={c.list_id}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.subscribers})</option>)}</select></label>
          <label>{t("Subject")}<input name="subject" required maxLength={200} defaultValue={c.subject} /></label>
          <label>{t("Message")}<textarea name="body" rows={8} required maxLength={20000} defaultValue={c.body} /></label>
        </Form></div>
      ) : <div className="card"><p><b>{c.subject}</b></p><pre style={{ whiteSpace: "pre-wrap" }}>{c.body}</pre></div>}
      {!canSend && c.status === "draft" && <p className="muted">{t("Only a manager can send campaigns.")}</p>}
    </main>
  );
}
