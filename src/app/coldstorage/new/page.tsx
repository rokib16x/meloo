import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions } from "@modules/accounting/service";
import { listRooms } from "@modules/coldstorage/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { createContractAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewContract() {
  const s = await requireSession();
  if (!(await userCan(s, "coldstorage.contract", "bill"))) notFound();
  const [{ rows: clients }, rooms, outlets, dims] = await Promise.all([listParties(s, { role: "customer", pageSize: 300 }), listRooms(s), outletChoices(s, catalogue, "coldstorage.contract", "create"), listDimensions(s).catch(() => [])]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/coldstorage">← Contracts</Link></nav>
      <h1>New storage contract</h1>
      <div className="card">
        <Form action={createContractAction} submit="Create contract">
          <label>Client<select name="clientId">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Room<select name="roomId"><option value="">Not tied to a room</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>Billing<select name="mode"><option value="both">Room rent and weight</option><option value="room">Room rent only</option><option value="weight">By weight only</option></select></label>
          <label>Monthly room rent<input name="monthlyRent" inputMode="decimal" defaultValue="0" /></label>
          <label>Discount on rent, %<input name="discountPct" inputMode="decimal" defaultValue="0" /></label>
          <label>Rate per kg per day<input name="ratePerKgDay" inputMode="decimal" defaultValue="0" /></label>
          <label>VAT on invoices, %<input name="taxRate" inputMode="decimal" defaultValue="15" /></label>
          <label>Starts<input name="startDate" type="date" defaultValue={today} required /></label>
          <label>Ends (optional)<input name="endDate" type="date" /></label>
          {dims.map((d) => (
            <label key={d.id}>{d.name} tag<select name="tag"><option value="">—</option>{d.values.filter((v) => v.is_active).map((v) => <option key={v.id} value={`${d.id}:${v.id}`}>{v.name}</option>)}</select></label>
          ))}
          <label>Note<input name="note" /></label>
        </Form>
      </div>
    </main>
  );
}
