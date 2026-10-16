import { listAliases, listInbound } from "@modules/mail_gateway/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { createAliasAction, deleteAliasAction, renewAliasAction, toggleAliasAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function InboundMailPage() {
  const s = await requireSession();
  const t = await getT();
  const [aliases, inbound, canEdit] = await orNotFound(Promise.all([listAliases(s), listInbound(s, 50), userCan(s, "mail_gateway.alias", "create")]));
  const tone = { created: "ok", replied: "info", ignored: "", failed: "bad" } as Record<string, string>;
  const label = { created: t("Created"), replied: t("Added to a ticket"), ignored: t("Ignored"), failed: t("Failed") } as Record<string, string>;
  return (
    <main style={{ maxWidth: 940 }}>
      <ControlPanel crumbs={[{ label: t("Inbound mail") }]} />
      <p className="lead">{t("Turn email into tickets and leads. Make an address here, then set your mail service (Postmark, Mailgun, SendGrid, or a forwarder) to post what it receives to the web address shown. A reply that carries a ticket number in its subject is added to that ticket.")}</p>
      <h2>{t("Addresses")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Becomes")}</th><th className="num" style={{ textAlign: "right" }}>{t("Received")}</th><th>{t("Last message")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {aliases.map((a) => (
            <tr key={a.id}>
              <td>{a.name}</td><td>{a.target === "ticket" ? t("A helpdesk ticket") : t("A CRM lead")}</td><td className="num" style={{ textAlign: "right" }}>{a.received}</td><td>{a.last_received_at ? a.last_received_at.slice(0, 16) : "—"}</td>
              <td><span className={`badge ${a.is_active ? "ok" : ""}`}>{a.is_active ? t("On") : t("Off")}</span></td>
              <td>{canEdit && (
                <span className="inline-row">
                  <Form action={toggleAliasAction} submit={a.is_active ? t("Turn off") : t("Turn on")} className=""><input type="hidden" name="id" value={a.id} /><input type="hidden" name="active" value={a.is_active ? "0" : "1"} /></Form>
                  <Form action={renewAliasAction} submit={t("New address")} className=""><input type="hidden" name="id" value={a.id} /></Form>
                  <Form action={deleteAliasAction} submit={t("Delete")} className=""><input type="hidden" name="id" value={a.id} /></Form>
                </span>
              )}</td>
            </tr>
          ))}
          {aliases.length === 0 && <tr><td colSpan={6} className="muted">{t("No addresses yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 520, marginTop: 12 }}>
          <Form action={createAliasAction} submit={t("Make an address")}>
            <label>{t("Name")}<input name="name" required maxLength={80} placeholder="support" /></label>
            <label>{t("What a message becomes")}<select name="target"><option value="ticket">{t("A helpdesk ticket")}</option><option value="lead">{t("A CRM lead")}</option></select></label>
          </Form>
        </div>
      )}
      <h2>{t("What arrived")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("When")}</th><th>{t("Address")}</th><th>{t("From")}</th><th>{t("Subject")}</th><th>{t("What happened")}</th></tr></thead>
        <tbody>
          {inbound.map((i) => <tr key={i.id}><td>{i.created_at.slice(0, 16)}</td><td>{i.alias_name}</td><td>{i.from_email}</td><td>{i.subject ?? ""}</td><td><span className={`badge ${tone[i.outcome]}`}>{label[i.outcome]}</span>{i.detail && <span className="muted"> {i.detail}</span>}</td></tr>)}
          {inbound.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
