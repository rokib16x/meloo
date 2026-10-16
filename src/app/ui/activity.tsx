import type { SessionUser } from "@/platform/auth/session";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { when } from "./time";

/** Who did what to a record, newest first: the trail every office system keeps next to the document. */
export async function ActivityCard({ session, recordId }: { session: SessionUser; recordId: string }) {
  const t = await getT();
  const rows = await withTenant(session.tenantId, async (tx) =>
    (await tx.query("SELECT a.action, a.at::text, u.name FROM audit_log a LEFT JOIN app_user u ON u.id = a.actor_id WHERE a.entity_id = $1 ORDER BY a.at DESC, a.id DESC LIMIT 30", [recordId])).rows,
  ).catch(() => []);
  if (!rows.length) return null;
  const verb = (action: string): string => {
    const last = action.split(".").pop() ?? action;
    const known: Record<string, string> = {
      create: t("Created"), update: t("Updated"), delete: t("Deleted"), post: t("Posted"), cancel: t("Cancelled"), confirm: t("Confirmed"),
      share: t("Shared with the customer"), accepted: t("Accepted online by the customer"), invite: t("Invited"), unapply: t("Payment un-applied"),
      reverse: t("Reversed"), apply: t("Applied"), count_applied: t("Count applied"), revoke: t("Revoked"),
    };
    return known[last] ?? last.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  };
  return (
    <>
      <h2>{t("Activity")}</h2>
      <div className="card">
        <ul className="activity">
          {rows.map((r, i) => (
            <li key={i}>
              <span className="dot" aria-hidden="true">{(r.name ?? "•").slice(0, 1).toUpperCase()}</span>
              <div><strong>{verb(r.action)}</strong> <span className="muted">· {r.name ?? t("The system")} · {when(r.at)}</span></div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
