import { listChainOutlets, listGroups } from "@modules/chain/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { groupAction, termsAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function Outlets() {
  const s = await requireSession();
  const t = await getT();
  const outlets = await orNotFound(listChainOutlets(s));
  const canEdit = await userCan(s, "chain.outlet", "terms");
  const groups = await listGroups(s).catch(() => []);
  const parties = canEdit ? (await listParties(s, { pageSize: 200 })).rows : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Outlets") }]} />
      <div className="grid">
        {outlets.map((o) => (
          <section className="card" key={o.outlet_id}>
            <h3>{o.name} <span className="muted">{o.parent_name}</span></h3>
            <p className="muted">{o.ownership === "franchise" ? t("{name} · royalty {r}% · marketing {m}%", { name: o.franchisee_name ?? "", r: Number(o.royalty_pct), m: Number(o.marketing_pct) }) : t("Company-owned")}{o.menu ? " · " + t("menu {name}", { name: o.menu }) : ""}</p>
            {canEdit && (
              <Form action={termsAction} submit={t("Save terms")}>
                <input type="hidden" name="outletId" value={o.outlet_id} />
                <label>{t("Run by")}<select name="ownership" defaultValue={o.ownership}><option value="company">{t("Company")}</option><option value="franchise">{t("Franchisee")}</option></select></label>
                <label>{t("Franchisee")}<select name="franchiseeId" defaultValue={o.franchisee_id ?? ""}><option value="">—</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label>{t("Royalty %")}<input name="royaltyPct" inputMode="decimal" defaultValue={Number(o.royalty_pct)} /></label>
                <label>{t("Marketing %")}<input name="marketingPct" inputMode="decimal" defaultValue={Number(o.marketing_pct)} /></label>
              </Form>
            )}
          </section>
        ))}
        {outlets.length === 0 && <p className="note">{t("No outlets yet. Add them in Settings → Outlets.")}</p>}
      </div>
      <h2>{t("Groups")}</h2>
      <div className="grid">
        {groups.map((g) => <section className="card" key={g.id}><h3>{g.name}</h3><div className="chips">{g.outlets.map((o) => <span className="chip" key={o.id}>{o.name}</span>)}</div></section>)}
        {groups.length === 0 && <p className="muted">{t("No groups yet.")}</p>}
      </div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>{t("New group")}</h3>
          <Form action={groupAction} submit={t("Add group")}>
            <label>{t("Name")}<input name="name" required placeholder={t("Airport format")} /></label>
            <fieldset><legend>{t("Outlets")}</legend><div className="checks">{outlets.map((o) => <label key={o.outlet_id}><span><input type="checkbox" name="outletIds" value={o.outlet_id} /> {o.name}</span></label>)}</div></fieldset>
          </Form>
        </div>
      )}
    </main>
  );
}
