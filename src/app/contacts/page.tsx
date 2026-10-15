import Link from "next/link";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../ui/can";

export const dynamic = "force-dynamic";

type Search = { q?: string; role?: string; inactive?: string; page?: string };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const page = Math.max(Number(sp.page) || 1, 1);
  const role = sp.role === "customer" || sp.role === "supplier" ? sp.role : undefined;
  const { rows, total } = await orNotFound(listParties(s, { q: sp.q, role, includeInactive: sp.inactive === "1", page }));
  const canAdd = await userCan(s, "contacts.party", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/contacts?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(role ? { role } : {}), ...(sp.inactive ? { inactive: "1" } : {}), page: String(p) })}`;

  return (
    <main>
      <h1>Contacts</h1>
      <form className="toolbar" action="/contacts">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, email, phone, BIN" aria-label="Search" style={{ minWidth: 260 }} />
        <select name="role" defaultValue={role ?? ""} aria-label="Filter">
          <option value="">Everyone</option>
          <option value="customer">Customers</option>
          <option value="supplier">Suppliers</option>
        </select>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" name="inactive" value="1" defaultChecked={sp.inactive === "1"} /> Show inactive
        </label>
        <button className="btn ghost" type="submit">Search</button>
        {canAdd && <Link className="btn" href="/contacts/new">New contact</Link>}
        {canAdd && <Link href="/contacts/import">Import CSV</Link>}
        <a href="/api/export/contacts">Export CSV</a>
      </form>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr><th>Name</th><th>Type</th><th>Phone</th><th>Email</th><th>City</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/contacts/${p.id}`}>{p.name}</Link> {!p.is_active && <span className="badge bad">Inactive</span>}
                </td>
                <td>
                  <div className="chips">
                    {p.is_customer && <span className="chip">Customer</span>}
                    {p.is_supplier && <span className="chip">Supplier</span>}
                  </div>
                </td>
                <td>{p.phone}</td>
                <td>{p.email}</td>
                <td>{p.city}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="muted">No contacts match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {total} contact{total === 1 ? "" : "s"} · page {page} of {pages}{" "}
        {page > 1 && <Link href={link(page - 1)}>← Previous</Link>} {page < pages && <Link href={link(page + 1)}>Next →</Link>}
      </p>
    </main>
  );
}
