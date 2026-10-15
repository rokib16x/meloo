import Link from "next/link";
import { listPriceLists } from "@modules/retail/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { createListAction } from "./actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PriceLists() {
  const s = await requireSession();
  const lists = await orNotFound(listPriceLists(s));
  const canEdit = await userCan(s, "retail.pricelist", "create");
  return (
    <main>
      <h1>Price lists</h1>
      <p className="lead">The default list applies to everyone. A customer on their own list gets that list's prices first. Inside a list, the biggest quantity break reached wins.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>List</th><th>When</th><th style={right}>Prices</th><th style={right}>Customers</th><th>Status</th></tr></thead>
        <tbody>
          {lists.map((l) => (
            <tr key={l.id}>
              <td><Link href={`/retail/lists/${l.id}`}>{l.name}</Link> {l.is_default && <span className="badge info">default</span>}</td>
              <td>{l.starts_on || l.ends_on ? `${l.starts_on ?? "…"} to ${l.ends_on ?? "…"}` : "always"}</td>
              <td className="num" style={right}>{l.prices}</td><td className="num" style={right}>{l.customers}</td>
              <td><span className={`badge ${l.is_active ? "ok" : ""}`}>{l.is_active ? "on" : "off"}</span></td>
            </tr>
          ))}
          {lists.length === 0 && <tr><td colSpan={5} className="muted">No price lists yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <>
          <h2>New price list</h2>
          <div className="card" style={{ maxWidth: 440 }}>
            <Form action={createListAction} submit="Add list">
              <label>Name<input name="name" required placeholder="Wholesale" /></label>
              <label className="checks"><span><input type="checkbox" name="isDefault" /> Default list (everyone)</span></label>
              <label>Starts on<input type="date" name="startsOn" /></label>
              <label>Ends on<input type="date" name="endsOn" /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
