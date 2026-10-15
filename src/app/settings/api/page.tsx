import Link from "next/link";
import { listApiTokens } from "@/platform/api/tokens";
import { requireGroup } from "@/platform/auth/next";
import { listWebhooks, WEBHOOK_EVENTS } from "@/platform/webhooks";
import { Form } from "../../ui/form";
import { when } from "../../ui/time";
import { createTokenAction, createWebhookAction, deleteWebhookAction, revokeTokenAction, toggleWebhookAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ApiPage() {
  const s = await requireGroup("base.security_admin");
  const a = { tenantId: s.tenantId, userId: s.userId };
  const [tokens, hooks] = await Promise.all([listApiTokens(a), listWebhooks(a)]);
  return (
    <main>
      <p><Link href="/settings">← Settings</Link></p>
      <h1>API and webhooks</h1>

      <h2>API tokens</h2>
      <p className="muted">A token lets your software read products, contacts and stock (<code>GET /api/v1/products</code>, <code>/contacts</code>, <code>/stock</code>) and, with write access, create them (<code>POST</code> a JSON body to <code>/products</code> or <code>/contacts</code>) as you, with your permissions. Send it as <code>Authorization: Bearer &lt;token&gt;</code>.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Name</th><th>Access</th><th>Owner</th><th>Created</th><th>Last used</th><th /></tr></thead>
        <tbody>
          {tokens.map((t) => (
            <tr key={t.id}>
              <td>{t.name}</td><td>{t.scope === "write" ? "Read and write" : "Read only"}</td><td>{t.user_name}</td><td>{when(t.created_at)}</td><td>{t.last_used_at ? when(t.last_used_at) : "Never"}</td>
              <td>{t.revoked_at ? <span className="badge bad">Revoked</span> : <form action={revokeTokenAction}><input type="hidden" name="id" value={t.id} /><button className="btn ghost" type="submit">Revoke</button></form>}</td>
            </tr>
          ))}
          {tokens.length === 0 && <tr><td colSpan={6} className="muted">No tokens yet.</td></tr>}
        </tbody>
      </table></div>
      <div className="card" style={{ maxWidth: 520 }}>
        <Form action={createTokenAction} submit="Create token"><label>Name<input name="name" required placeholder="Accounting export" /></label><label>Access<select name="scope"><option value="read">Read only</option><option value="write">Read and write (create products and contacts)</option></select></label></Form>
      </div>

      <h2>Webhooks</h2>
      <p className="muted">Meloo sends a signed JSON message to your address when one of the chosen things happens. Check the <code>X-Meloo-Signature</code> header: HMAC-SHA256 of <code>timestamp.body</code> with the secret. Failed deliveries are retried.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Address</th><th>Events</th><th>Last delivery</th><th /></tr></thead>
        <tbody>
          {hooks.map((h) => (
            <tr key={h.id}>
              <td className="mono">{h.url}</td>
              <td><div className="chips">{h.events.map((e) => <span className="chip" key={e}>{e}</span>)}</div></td>
              <td>{h.last_at ? <>{h.last_status} · {when(h.last_at)}</> : <span className="muted">Not yet</span>}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                <form action={toggleWebhookAction} style={{ display: "inline" }}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="active" value={h.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{h.is_active ? "Pause" : "Resume"}</button></form>{" "}
                <form action={deleteWebhookAction} style={{ display: "inline" }}><input type="hidden" name="id" value={h.id} /><button className="btn ghost" type="submit">Delete</button></form>
              </td>
            </tr>
          ))}
          {hooks.length === 0 && <tr><td colSpan={4} className="muted">No webhooks yet.</td></tr>}
        </tbody>
      </table></div>
      <div className="card" style={{ maxWidth: 520 }}>
        <Form action={createWebhookAction} submit="Add webhook">
          <label>Address<input name="url" type="url" required placeholder="https://example.com/meloo-hook" /></label>
          <fieldset><legend>Events</legend><div className="checks">{WEBHOOK_EVENTS.map((e) => <label key={e}><input type="checkbox" name="events" value={e} /> {e}</label>)}</div></fieldset>
        </Form>
      </div>
    </main>
  );
}
