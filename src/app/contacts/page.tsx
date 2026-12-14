import Link from "next/link";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

type Search = { q?: string; role?: string; inactive?: string; page?: string };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const page = Math.max(Number(sp.page) || 1, 1);
  const role = sp.role === "customer" || sp.role === "supplier" ? sp.role : undefined;
  const { rows, total } = await orNotFound(listParties(s, { q: sp.q, role, includeInactive: sp.inactive === "1", page }));
  const canAdd = await userCan(s, "contacts.party", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/contacts?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(role ? { role } : {}), ...(sp.inactive ? { inactive: "1" } : {}), page: String(p) })}`;

  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Contacts") }]} />
      <form className="toolbar" action="/contacts">
        <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search name, email, phone, BIN")} aria-label={t("Search")} style={{ minWidth: 260 }} />
        <select name="role" defaultValue={role ?? ""} aria-label={t("Filter")}>
          <option value="">{t("Everyone")}</option>
          <option value="customer">{t("Customers")}</option>
          <option value="supplier">{t("Suppliers")}</option>
        </select>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" name="inactive" value="1" defaultChecked={sp.inactive === "1"} /> {t("Show inactive")}
        </label>
        <button className="btn ghost" type="submit">{t("Search")}</button>
        {canAdd && <Link className="btn" href="/contacts/new">{t("New contact")}</Link>}
        {canAdd && <Link href="/contacts/import">{t("Import CSV")}</Link>}
        <a href="/api/export/contacts">{t("Export CSV")}</a>
      </form>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr><th>{t("Name")}</th><th>{t("Type")}</th><th>{t("Phone")}</th><th>{t("Email")}</th><th>{t("City")}</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/contacts/${p.id}`}>{p.name}</Link> {!p.is_active && <span className="badge bad">{t("Inactive")}</span>}
                </td>
                <td>
                  <div className="chips">
                    {p.is_customer && <span className="chip">{t("Customer")}</span>}
                    {p.is_supplier && <span className="chip">{t("Supplier")}</span>}
                  </div>
                </td>
                <td>{p.phone}</td>
                <td>{p.email}</td>
                <td>{p.city}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="muted">{t("No contacts match.")}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {total === 1 ? t("1 contact") : t("{n} contacts", { n: total })} · {t("page {page} of {pages}", { page, pages })}{" "}
        {page > 1 && <Link href={link(page - 1)}>{t("← Previous")}</Link>} {page < pages && <Link href={link(page + 1)}>{t("Next →")}</Link>}
      </p>
    </main>
  );
}
