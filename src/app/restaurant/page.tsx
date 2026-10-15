import Link from "next/link";
import { catalogue } from "@modules/index";
import { listOpenTabs, listTables } from "@modules/restaurant/service";
import { getT } from "@/i18n/server";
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
  const t = await getT();
  const [tables, tabs] = await orNotFound(Promise.all([listTables(s), listOpenTabs(s)]));
  const canSetup = await userCan(s, "restaurant.table", "create");
  const outletId = tables[0]?.outlet_id ?? (await withTenant(s.tenantId, rootOutletId));
  const takeaways = tabs.filter((x) => !x.table_id);
  const total = new Map(tabs.map((x) => [x.id, x.subtotal]));
  return (
    <main>
      <h1>{t("Floor")}</h1>
      <div className="floor">
        {tables.map((tb) => (
          <section key={tb.id} className={`floor-table ${tb.tab_id ? "busy" : ""}`}>
            <header><strong>{tb.name}</strong><span className="muted">{t("{n} seats", { n: tb.seats })}</span></header>
            {tb.tab_id ? (
              <>
                <p className="num">{total.get(tb.tab_id) ?? "0.00"}</p>
                <p className="muted">{t("{n} guests · {min} min", { n: tb.guests ?? 0, min: minutes(tb.opened_at!) })}</p>
                <Link className="btn" href={`/restaurant/tabs/${tb.tab_id}`}>{t("Open tab")}</Link>
              </>
            ) : (
              <Form action={openTabAction} submit={t("Seat guests")} className="floor-form">
                <input type="hidden" name="outletId" value={tb.outlet_id} /><input type="hidden" name="tableId" value={tb.id} />
                <label>{t("Guests")}<input name="guests" inputMode="numeric" defaultValue="2" /></label>
              </Form>
            )}
          </section>
        ))}
        {tables.length === 0 && <p className="note">{t("No tables yet.")}{canSetup ? <> {t("Add them in")} <Link href="/restaurant/menu">{t("Menu setup")}</Link>.</> : " " + t("Ask a manager to add them.")}</p>}
      </div>

      <h2>{t("Takeaway and counter")}</h2>
      <div className="actions">
        {takeaways.map((x) => <Link key={x.id} className="btn ghost" href={`/restaurant/tabs/${x.id}`}>{x.number} · {x.subtotal}</Link>)}
        <Form action={openTabAction} submit={t("New takeaway")} className="floor-inline"><input type="hidden" name="outletId" value={outletId} /><input type="hidden" name="guests" value="1" /></Form>
      </div>
    </main>
  );
}
