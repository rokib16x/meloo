import Link from "next/link";
import { listSignRequests } from "@modules/sign/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function SignPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canAdd] = await orNotFound(Promise.all([listSignRequests(s), userCan(s, "sign.request", "create")]));
  const label = { pending: t("Waiting"), completed: t("Signed by all"), cancelled: t("Cancelled") };
  const tone = { pending: "warn", completed: "ok", cancelled: "bad" };
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Signature requests") }]} actions={canAdd && <Link className="btn" href="/sign/new">{t("New request")}</Link>} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Request")}</th><th>{t("Document")}</th><th>{t("Signed")}</th><th>{t("Status")}</th><th>{t("Made")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}><td><Link href={`/sign/${r.id}`}>{r.number}</Link> {r.title}</td><td>{r.document_name}</td><td>{r.signers.filter((x) => x.status === "signed").length} / {r.signers.length}</td><td><span className={`badge ${tone[r.status]}`}>{label[r.status]}</span></td><td>{r.created_at.slice(0, 10)}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No signature requests yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
