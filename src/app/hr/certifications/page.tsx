import Link from "next/link";
import { listCertificates, type CertificateRow } from "@modules/hr/skills";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { filterValues, parseSearch, type SearchSpec } from "../../ui/kit/search";

export const dynamic = "force-dynamic";

/** Certificates across the company, soonest to run out first. They are added on each person's Resume tab. */
export default async function Certifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const LABEL: Record<CertificateRow["status"], string> = { valid: t("Valid"), expiring: t("Runs out within 60 days"), expired: t("Expired"), no_expiry: t("Does not expire") };
  const TONE: Record<CertificateRow["status"], string> = { valid: "ok", expiring: "warn", expired: "bad", no_expiry: "" };
  const spec: SearchSpec = {
    filters: (["expiring", "expired", "valid", "no_expiry"] as const).map((k) => ({ key: `status:${k}`, label: LABEL[k], group: "status" })),
    groupBy: [],
    views: ["list"],
  };
  const state = parseSearch(spec, raw);
  const rows = await orNotFound(listCertificates(s, { q: state.q, status: filterValues(state, "status") as CertificateRow["status"][] }));
  const base = "/hr/certifications";
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Certifications") }]} search={{ base, spec, state, placeholder: t("Search by certificate, person or issuer") }} />
      {rows.length === 0 ? (
        <div className="empty-teach">
          <h3>{state.filters.length || state.q ? t("Nothing matches this search.") : t("No certificates yet")}</h3>
          <p className="muted">{t("Add certificates on a person's Resume tab. Give the end date as the expiry, and this list warns you before it runs out.")}</p>
        </div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Employee")}</th><th>{t("Certificate")}</th><th>{t("Issued by")}</th><th>{t("Department")}</th><th>{t("Since")}</th><th>{t("Expires")}</th><th>{t("Status")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/hr/employees/${r.employee_id}`}>{r.employee_name}</Link></td>
                <td>{r.title}</td>
                <td>{r.organisation ?? ""}</td>
                <td>{r.department_name ?? ""}</td>
                <td className="num">{r.date_from ?? ""}</td>
                <td className="num">{r.date_to ?? ""}</td>
                <td><span className={`badge ${TONE[r.status]}`}>{LABEL[r.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
