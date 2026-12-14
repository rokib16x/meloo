import { listOpenings, listRecruiters } from "@modules/recruitment/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { ApplicantForm } from "../applicant-form";
import { createApplicantAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewApplicant({ searchParams }: { searchParams: Promise<{ opening?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [openings, users] = await orNotFound(Promise.all([listOpenings(s, { state: "open" }), listRecruiters(s)]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Job positions"), href: "/recruitment" }, { label: t("New applicant") }]} />
      <div className="rsheet" style={{ maxWidth: 720 }}>{openings.length ? <ApplicantForm action={createApplicantAction} openings={openings} users={users} openingId={sp.opening} submit={t("Add applicant")} /> : <p className="muted">{t("Open a position first.")}</p>}</div>
    </main>
  );
}
