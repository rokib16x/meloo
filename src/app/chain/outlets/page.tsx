import { listChainOutlets, listGroups } from "@modules/chain/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { groupAction, termsAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Outlets() {
  const s = await requireSession();
  const outlets = await orNotFound(listChainOutlets(s));
  const canEdit = await userCan(s, "chain.outlet", "terms");
  const groups = await listGroups(s).catch(() => []);
  const parties = canEdit ? (await listParties(s, { pageSize: 200 })).rows : [];
  return (
    <main>
      <h1>Outlets</h1>
      <div className="grid">
        {outlets.map((o) => (
          <section className="card" key={o.outlet_id}>
            <h3>{o.name} <span className="muted">{o.parent_name}</span></h3>
            <p className="muted">{o.ownership === "franchise" ? `${o.franchisee_name} · royalty ${Number(o.royalty_pct)}% · marketing ${Number(o.marketing_pct)}%` : "Company-owned"}{o.menu ? ` · menu ${o.menu}` : ""}</p>
            {canEdit && (
              <Form action={termsAction} submit="Save terms">
                <input type="hidden" name="outletId" value={o.outlet_id} />
                <label>Run by<select name="ownership" defaultValue={o.ownership}><option value="company">Company</option><option value="franchise">Franchisee</option></select></label>
                <label>Franchisee<select name="franchiseeId" defaultValue={o.franchisee_id ?? ""}><option value="">—</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label>Royalty %<input name="royaltyPct" inputMode="decimal" defaultValue={Number(o.royalty_pct)} /></label>
                <label>Marketing %<input name="marketingPct" inputMode="decimal" defaultValue={Number(o.marketing_pct)} /></label>
              </Form>
            )}
          </section>
        ))}
        {outlets.length === 0 && <p className="note">No outlets yet. Add them in Settings → Outlets.</p>}
      </div>
      <h2>Groups</h2>
      <div className="grid">
        {groups.map((g) => <section className="card" key={g.id}><h3>{g.name}</h3><div className="chips">{g.outlets.map((o) => <span className="chip" key={o.id}>{o.name}</span>)}</div></section>)}
        {groups.length === 0 && <p className="muted">No groups yet.</p>}
      </div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>New group</h3>
          <Form action={groupAction} submit="Add group">
            <label>Name<input name="name" required placeholder="Airport format" /></label>
            <fieldset><legend>Outlets</legend><div className="checks">{outlets.map((o) => <label key={o.outlet_id}><span><input type="checkbox" name="outletIds" value={o.outlet_id} /> {o.name}</span></label>)}</div></fieldset>
          </Form>
        </div>
      )}
    </main>
  );
}
