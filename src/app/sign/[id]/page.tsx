import Link from "next/link";
import { notFound } from "next/navigation";
import { getSignRequest } from "@modules/sign/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { PrintButton } from "../../ui/print-button";
import { cancelSignRequestAction } from "../actions";

export const dynamic = "force-dynamic";

/** The request and, once people have signed, its certificate: who, when, from where, and the fingerprint of the file that was signed. */
export default async function SignRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const r = await getSignRequest(s, id).catch(() => notFound());
  const canWrite = await userCan(s, "sign.request", "write");
  const label = { pending: t("Waiting"), completed: t("Signed by all"), cancelled: t("Cancelled") };
  const tone = { pending: "warn", completed: "ok", cancelled: "bad" };
  const sl = { pending: t("Waiting"), signed: t("Signed"), declined: t("Declined") };
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Signature requests"), href: "/sign" }, { label: r.number }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && r.status === "pending" && <Form action={cancelSignRequestAction} submit={t("Cancel request")} className=""><input type="hidden" name="id" value={r.id} /></Form>}
          <PrintButton />
        </div><span className={`badge ${tone[r.status]}`}>{label[r.status]}</span></div>
      </ControlPanel>
      <h1>{r.title}</h1>
      <p className="lead">{r.document_name} · {r.file_name} · {t("asked by {name} on {date}", { name: r.created_by_name, date: r.created_at.slice(0, 10) })}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Signer")}</th><th>{t("Status")}</th><th>{t("When")}</th><th>{t("From")}</th><th>{t("Signature")}</th></tr></thead>
        <tbody>
          {r.signers.map((x) => (
            <tr key={x.id}>
              <td>{x.name}<br /><span className="muted">{x.email}</span></td>
              <td>{sl[x.status]}{x.decline_reason ? `: ${x.decline_reason}` : ""}</td>
              <td>{x.signed_at ? x.signed_at.slice(0, 19).replace("T", " ") : ""}</td><td className="mono">{x.signed_from ?? ""}</td>
              <td>{x.status === "signed" && <>{x.signed_name}{x.signature_png && <><br />{/* eslint-disable-next-line @next/next/no-img-element */}<img src={x.signature_png} alt={t("Signature of {name}", { name: x.name })} style={{ maxWidth: 200, background: "#fff", border: "1px solid var(--border)" }} /></>}</>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="muted">{t("Fingerprint of the file that was signed (SHA-256):")} <code style={{ wordBreak: "break-all" }}>{r.file_sha256}</code></p>
      <p className="muted"><Link href={`/documents/${r.document_id}`}>{t("Open the document")}</Link></p>
    </main>
  );
}
