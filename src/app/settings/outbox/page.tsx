import { requireGroup } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { when } from "../../ui/time";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function Outbox() {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const rows = await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT id, to_email, subject, body, status, attempts, last_error, created_at FROM outbox ORDER BY created_at DESC LIMIT 100")).rows);
  // Message bodies hold one-time links. They are shown only while developing, never in production.
  const showBody = process.env.NODE_ENV !== "production";
  return (
    <main>
      <h1>{t("Outbox")}</h1>
      <p className="lead">{t("Email Meloo has queued for people in your company.")} {process.env.MELOO_SMTP_URL ? t("Messages are sent through your mail server.") : t("No mail server is configured, so messages wait here.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("When")}</th><th>{t("To")}</th><th>{t("Subject")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <td>{when(m.created_at)}</td><td>{m.to_email}</td>
              <td>{m.subject}{showBody && <pre className="mono" style={{ whiteSpace: "pre-wrap", margin: "6px 0 0" }}>{m.body}</pre>}</td>
              <td><span className={`badge ${m.status === "sent" ? "ok" : m.status === "failed" ? "bad" : "warn"}`}>{t(m.status)}</span>{m.last_error && <div className="muted">{m.last_error}</div>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing queued.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
