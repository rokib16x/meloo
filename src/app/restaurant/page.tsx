import Link from "next/link";
import { catalogue } from "@modules/index";
import { listOpenTabs, listTables } from "@modules/restaurant/service";
import { requireSession } from "@/platform/auth/next";
import { rootOutletId } from "@/platform/org/outlets";
import { withTenant } from "@/platform/db/tx";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { openTabAction } from "./actions";

export const dynamic = "force-dynamic";

const minutes = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

export default async function Floor() {
  const s = await requireSession();
  const [tables, tabs] = await orNotFound(Promise.all([listTables(s), listOpenTabs(s)]));
  const canSetup = await userCan(s, "restaurant.table", "create");
  const outletId = tables[0]?.outlet_id ?? (await withTenant(s.tenantId, rootOutletId));
  const takeaways = tabs.filter((t) => !t.table_id);
  const total = new Map(tabs.map((t) => [t.id, t.subtotal]));
  return (
    <main>
      <h1>Floor</h1>
      <div className="floor">
        {tables.map((t) => (
          <section key={t.id} className={`floor-table ${t.tab_id ? "busy" : ""}`}>
            <header><strong>{t.name}</strong><span className="muted">{t.seats} seats</span></header>
            {t.tab_id ? (
              <>
                <p className="num">{total.get(t.tab_id) ?? "0.00"}</p>
                <p className="muted">{t.guests} guests · {minutes(t.opened_at!)} min</p>
                <Link className="btn" href={`/restaurant/tabs/${t.tab_id}`}>Open tab</Link>
              </>
            ) : (
              <Form action={openTabAction} submit="Seat guests" className="floor-form">
                <input type="hidden" name="outletId" value={t.outlet_id} /><input type="hidden" name="tableId" value={t.id} />
                <label>Guests<input name="guests" inputMode="numeric" defaultValue="2" /></label>
              </Form>
            )}
          </section>
        ))}
        {tables.length === 0 && <p className="note">No tables yet.{canSetup ? <> Add them in <Link href="/restaurant/menu">Menu setup</Link>.</> : " Ask a manager to add them."}</p>}
      </div>

      <h2>Takeaway and counter</h2>
      <div className="actions">
        {takeaways.map((t) => <Link key={t.id} className="btn ghost" href={`/restaurant/tabs/${t.id}`}>{t.number} · {t.subtotal}</Link>)}
        <Form action={openTabAction} submit="New takeaway" className="floor-inline"><input type="hidden" name="outletId" value={outletId} /><input type="hidden" name="guests" value="1" /></Form>
      </div>
    </main>
  );
}
