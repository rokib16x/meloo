import Link from "next/link";
import { getLockDate, listMoves, trialBalance } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";

export const dynamic = "force-dynamic";

export default async function AccountingHome() {
  const s = await requireSession();
  const t = await getT();
  const [drafts, posted, lock, tb] = await orNotFound(Promise.all([listMoves(s, { status: "draft", pageSize: 1 }), listMoves(s, { status: "posted", pageSize: 1 }), getLockDate(s), trialBalance(s)]));
  return (
    <main>
      <h1>{t("Accounting")}</h1>
      <div className="grid" style={{ marginTop: 16 }}>
        <Link href="/accounting/entries?status=draft" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{drafts.total}</h3><p className="muted">{t("draft entries waiting to be posted")}</p>
        </Link>
        <Link href="/accounting/entries?status=posted" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{posted.total}</h3><p className="muted">{t("posted entries")}</p>
        </Link>
        <Link href="/accounting/reports/trial-balance" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{tb.total_debit}</h3><p className="muted">{t("total debits = total credits")}</p>
        </Link>
        <Link href="/accounting/settings" className="card" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>{lock ?? t("Open")}</h3><p className="muted">{t("books closed up to")}</p>
        </Link>
      </div>
    </main>
  );
}
