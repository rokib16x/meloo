import Link from "next/link";
import { getSettings, listPages } from "@modules/website/service";
import { findTenantSlug } from "@/platform/tenants";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { savePageAction, saveSettingsAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function WebsitePage() {
  const s = await requireSession();
  const t = await getT();
  const [settings, pages, canLive, canAdd, slug] = await orNotFound(Promise.all([getSettings(s), listPages(s), userCan(s, "website.page", "live"), userCan(s, "website.page", "create"), findTenantSlug(s.tenantId)]));
  const base = (process.env.MELOO_BASE_URL ?? "http://localhost:3001").replace(/\/+$/, "");
  return (
    <main style={{ maxWidth: 860 }}>
      <ControlPanel crumbs={[{ label: t("Website") }]} />
      <p className="lead">{settings.is_live ? <>{t("Your site is live at")} <a href={`/w/${slug}`}>{base}/w/{slug}</a></> : t("Your site is switched off. Visitors see nothing until you switch it on.")}</p>
      {canLive && <div className="card"><h3>{t("Site settings")}</h3><Form action={saveSettingsAction} submit={t("Save")}>
        <label>{t("Site name")}<input name="siteTitle" required maxLength={100} defaultValue={settings.site_title} /></label>
        <label>{t("Email contact messages to (optional)")}<input name="contactEmail" type="email" maxLength={200} defaultValue={settings.contact_email ?? ""} /></label>
        <label>{t("A contact message also becomes")}<select name="contactDestination" defaultValue={settings.contact_destination}>
          <option value="messages">{t("Nothing: it stays in Messages")}</option>
          <option value="lead">{t("A lead in the CRM")}</option>
          <option value="ticket">{t("A helpdesk ticket")}</option>
          <option value="both">{t("A lead and a ticket")}</option>
        </select></label>
        <label className="inline"><input type="checkbox" name="isLive" defaultChecked={settings.is_live} /> {t("The site is live")}</label>
      </Form></div>}
      <h2>{t("Pages")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Page")}</th><th>{t("Web address")}</th><th>{t("In the menu")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {pages.map((p) => <tr key={p.id}><td><Link href={`/website/pages/${p.id}`}>{p.title}</Link></td><td className="mono">/{p.slug}</td><td>{p.in_menu ? t("Yes") : ""}</td><td>{p.is_published ? <span className="badge ok">{t("Published")}</span> : <span className="badge">{t("Draft")}</span>}</td></tr>)}
          {pages.length === 0 && <tr><td colSpan={4} className="muted">{t("No pages yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canAdd && <div className="card"><h3>{t("New page")}</h3><Form action={savePageAction} submit={t("Create page")}>
        <label>{t("Title")}<input name="title" required maxLength={160} /></label>
        <label>{t("Text")}<textarea name="body" rows={5} maxLength={100000} placeholder={t("# Heading, then text. Start lines with - for bullets.")} /></label>
        <label className="inline"><input type="checkbox" name="isPublished" /> {t("Published")}</label>
        <label className="inline"><input type="checkbox" name="inMenu" /> {t("Show in the menu")}</label>
      </Form></div>}
    </main>
  );
}
