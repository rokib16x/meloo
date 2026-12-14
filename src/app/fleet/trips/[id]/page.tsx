import Link from "next/link";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { getTrip, listVehicles } from "@modules/fleet/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { completeTripAction, deleteTripAction } from "../../actions";
import { TripForm } from "../../trip-form";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const trip = await getTrip(s, id).catch(() => notFound());
  const draft = trip.status === "draft";
  const canComplete = await userCan(s, "fleet.trip", "complete");
  const [vans, { rows: clients }, { rows: people }, outlets, journals] = draft
    ? await Promise.all([listVehicles(s), listParties(s, { role: "customer", pageSize: 300 }), listParties(s, { role: "supplier", pageSize: 300 }), outletChoices(s, catalogue, "fleet.trip", "create"), listJournals(s).catch(() => [])])
    : [[], { rows: [] }, { rows: [] }, [], []];
  return (
    <main>
      <PageHeader back={{ href: "/fleet/trips", label: t("Trips") }} title={trip.number ?? t("Draft trip")} sub={<>{trip.reg_no} · {trip.route} · {trip.trip_date}{trip.client_name ? ` · ${trip.client_name}` : ""}</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Planned") }, { key: "done", label: t("Completed") }]} current={trip.status} cancelled={undefined} />} />
      {draft ? (
        <div className="card"><TripForm trip={trip} vans={vans} clients={clients} people={people} outlets={outlets} /></div>
      ) : (
        <>
          <div className="scroll"><table className="data"><tbody>
            {trip.costs.map((c) => <tr key={c.id}><td>{c.kind === "fuel" ? t("Fuel") : c.kind === "toll" ? t("Toll") : t("Other")}</td><td>{c.paid_by === "client" ? t("paid by client") : t("paid by us")}</td><td className="num" style={{ textAlign: "right" }}>{c.amount}</td></tr>)}
            {trip.crew.map((c) => <tr key={c.id}><td>{c.person} ({c.role === "helper" ? t("Helper") : t("Driver")})</td><td>{Number(c.advance_deducted) ? t("advance {amount}", { amount: c.advance_deducted }) : ""}</td><td className="num" style={{ textAlign: "right" }}>{c.amount}</td></tr>)}
          </tbody></table></div>
          <p>
            {trip.cost_move_id && <><Link href={`/accounting/entries/${trip.cost_move_id}`}>{t("Costs entry")}</Link> · </>}
            {trip.crew_move_id && <><Link href={`/accounting/entries/${trip.crew_move_id}`}>{t("Crew pay entry")}</Link> · </>}
            {trip.invoice_id && <Link href={`/billing/${trip.invoice_id}`}>{t("Client invoice")}</Link>}
          </p>
        </>
      )}
      <div className="toolbar">
        {draft && canComplete && (
          <Form action={completeTripAction} submit={t("Complete trip and book it")} className="">
            <input type="hidden" name="id" value={trip.id} />
            <label>{t("Costs paid from")} <select name="journalId">{journals.filter((j) => j.kind === "cash" || j.kind === "bank").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
          </Form>
        )}
        {draft && <RowMenu><Form action={deleteTripAction} submit={t("Delete draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={trip.id} /></Form></RowMenu>}
      </div>
    </main>
  );
}
