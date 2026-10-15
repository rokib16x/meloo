import Link from "next/link";
import { notFound } from "next/navigation";
import { getCount } from "@modules/inventory/counts";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { SubmitCount } from "./sheet";
import { cancelCountAction } from "../../actions";
import { loadPickers } from "../../pickers";
import { userCan } from "../../../ui/can";

export const dynamic = "force-dynamic";

export default async function CountSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const { session, lines } = await getCount(s, id).catch(() => notFound());
  const open = session.status === "open";
  const [canApply, pick] = await Promise.all([userCan(s, "inventory.move", "adjust"), open ? loadPickers(s) : Promise.resolve(null)]);
  return (
    <main style={{ maxWidth: 820 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/inventory/counts">{t("← Counts")}</Link></nav>
      <h1>{session.number} · {session.location_name}</h1>
      <p className="lead">{open ? t("Enter what you counted. Leave a line empty if you did not count it: it is left alone.") : t("This count is {status}.", { status: t(session.status) })}</p>
      <SubmitCount
        id={session.id}
        open={open}
        canApply={canApply}
        lines={lines.map((l) => ({ id: l.id, label: `${l.product_name}${l.lot_code ? ` · ${t("batch {code}", { code: l.lot_code })}` : ""}`, uom: l.uom, expected: String(Number(l.expected)), counted: l.counted === null ? "" : String(Number(l.counted)), applied: l.applied }))}
        products={pick?.products.map((p) => ({ id: p.id, name: p.name })) ?? []}
      />
      {open && (
        <form action={cancelCountAction} style={{ marginTop: 12 }}><input type="hidden" name="id" value={session.id} /><button className="btn ghost" type="submit">{t("Cancel this count")}</button></form>
      )}
    </main>
  );
}
