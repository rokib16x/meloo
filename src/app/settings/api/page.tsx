import Link from "next/link";
import { allResources } from "@/platform/api/registry";
import { areaOf } from "@/platform/api/events";
import { listApiTokens } from "@/platform/api/tokens";
import { listApiClients } from "@/platform/api/oauth";
import { requireGroup } from "@/platform/auth/next";
import { listWebhooks, WEBHOOK_EVENTS } from "@/platform/webhooks";
import { Form } from "../../ui/form";
import { when } from "../../ui/time";
import { createClientAction, createTokenAction, createWebhookAction, deleteWebhookAction, revokeClientAction, revokeTokenAction, toggleWebhookAction } from "../actions";
import { getT } from "@/i18n/server";
import { AddDialog, DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function ApiPage() {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const a = { tenantId: s.tenantId, userId: s.userId };
  const areas = [...new Set(allResources().map((r) => areaOf(r.entity)))].sort();
  const [tokens, hooks, clients] = await Promise.all([listApiTokens(a), listWebhooks(a), listApiClients(a)]);
  return (
    <main>
      <p><Link href="/settings">← {t("Settings")}</Link></p>
      <h1>{t("API and webhooks")}</h1>

      <h2>{t("API tokens")}</h2>
      <p className="muted">{t("A token lets your software read products, contacts and stock (GET /api/v1/products, /contacts, /stock) and, with write access, create them (POST a JSON body to /products or /contacts) as you, with your permissions. Send it as Authorization: Bearer <token>.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Access")}</th><th>{t("Areas")}</th><th>{t("Owner")}</th><th>{t("Created")}</th><th>{t("Last used")}</th><th /></tr></thead>
        <tbody>
          {tokens.map((k) => (
            <tr key={k.id}>
              <td>{k.name}</td><td>{k.scope === "write" ? t("Read and write") : t("Read only")}</td><td>{k.areas.length ? k.areas.join(", ") : t("Everything you can use")}</td><td>{k.user_name}</td><td>{when(k.created_at)}</td><td>{k.last_used_at ? when(k.last_used_at) : t("Never")}</td>
              <td>{k.revoked_at ? <span className="badge bad">{t("Revoked")}</span> : <form action={revokeTokenAction}><input type="hidden" name="id" value={k.id} /><button className="btn ghost" type="submit">{t("Revoke")}</button></form>}</td>
            </tr>
          ))}
          {tokens.length === 0 && <tr><td colSpan={7} className="muted">{t("No tokens yet.")}</td></tr>}
        </tbody>
      </table></div>
      <AddDialog title={t("Create token")} trigger={t("Create token")} where="inline">
        <Form action={createTokenAction} submit={t("Create token")}><label>{t("Name")}<input name="name" required placeholder={t("Accounting export")} /></label><label>{t("Access")}<select name="scope"><option value="read">{t("Read only")}</option><option value="write">{t("Read and write (create products and contacts)")}</option></select></label>
          <fieldset><legend>{t("Limit to these areas (none ticked: everything you can use)")}</legend><div className="checks">{areas.map((x) => <label key={x}><span><input type="checkbox" name="areas" value={x} /> {x}</span></label>)}</div></fieldset></Form>
      </AddDialog>

      <h2>{t("OAuth clients")}</h2>
      <p className="muted">{t("For a server that signs in by itself: it posts grant_type=client_credentials with its client id and secret to /api/oauth/token and gets a token that lasts an hour. It acts as you, with your permissions, and can be limited to read access or some areas.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Access")}</th><th>{t("Areas")}</th><th>{t("Acts as")}</th><th>{t("Created")}</th><th>{t("Last used")}</th><th /></tr></thead>
        <tbody>
          {clients.map((k) => (
            <tr key={k.id}>
              <td>{k.name}</td><td>{k.scope === "write" ? t("Read and write") : t("Read only")}</td><td>{k.areas.length ? k.areas.join(", ") : t("Everything you can use")}</td><td>{k.user_name}</td><td>{when(k.created_at)}</td><td>{k.last_used_at ? when(k.last_used_at) : t("Never")}</td>
              <td>{k.revoked_at ? <span className="badge bad">{t("Revoked")}</span> : <form action={revokeClientAction}><input type="hidden" name="id" value={k.id} /><button className="btn ghost" type="submit">{t("Revoke")}</button></form>}</td>
            </tr>
          ))}
          {clients.length === 0 && <tr><td colSpan={7} className="muted">{t("No OAuth clients yet.")}</td></tr>}
        </tbody>
      </table></div>
      <AddDialog title={t("Create client")} trigger={t("Create client")} where="inline">
        <Form action={createClientAction} submit={t("Create client")}><label>{t("Name")}<input name="name" required placeholder={t("Warehouse scanner")} /></label><label>{t("Access")}<select name="scope"><option value="read">{t("Read only")}</option><option value="write">{t("Read and write (create products and contacts)")}</option></select></label>
          <fieldset><legend>{t("Limit to these areas (none ticked: everything you can use)")}</legend><div className="checks">{areas.map((x) => <label key={x}><span><input type="checkbox" name="areas" value={x} /> {x}</span></label>)}</div></fieldset></Form>
      </AddDialog>

      <h2>{t("Webhooks")}</h2>
      <p className="muted">{t("Meloo sends a signed JSON message to your address when one of the chosen things happens. Check the X-Meloo-Signature header: HMAC-SHA256 of timestamp.body with the secret. Failed deliveries are retried.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Address")}</th><th>{t("Events")}</th><th>{t("Last delivery")}</th><th /></tr></thead>
        <tbody>
          {hooks.map((h) => (
            <tr key={h.id}>
              <td className="mono">{h.url}</td>
              <td><div className="chips">{h.events.map((e) => <span className="chip" key={e}>{e}</span>)}</div></td>
              <td>{h.last_at ? <>{h.last_status} · {when(h.last_at)}</> : <span className="muted">{t("Not yet")}</span>}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                <form action={toggleWebhookAction} style={{ display: "inline" }}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="active" value={h.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{h.is_active ? t("Pause") : t("Resume")}</button></form>{" "}
                <RowMenu><DeleteForm action={deleteWebhookAction} label={t("Delete")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={h.id} /></DeleteForm></RowMenu>
              </td>
            </tr>
          ))}
          {hooks.length === 0 && <tr><td colSpan={4} className="muted">{t("No webhooks yet.")}</td></tr>}
        </tbody>
      </table></div>
      <AddDialog title={t("Add webhook")} trigger={t("Add webhook")} where="inline">
        <Form action={createWebhookAction} submit={t("Add webhook")}>
          <label>{t("Address")}<input name="url" type="url" required placeholder="https://example.com/meloo-hook" /></label>
          <fieldset><legend>{t("Events")}</legend><div className="checks">{WEBHOOK_EVENTS.map((e) => <label key={e}><input type="checkbox" name="events" value={e} /> {e}</label>)}</div></fieldset>
        </Form>
      </AddDialog>
    </main>
  );
}
