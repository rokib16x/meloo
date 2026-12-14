import Link from "next/link";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { getMove, listAccounts, listDimensions, listJournals } from "@modules/accounting/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { deleteEntryAction, postEntryAction, reverseEntryAction, reviewMoveAction } from "../../actions";
import { moveReview } from "@modules/accounting/setup";
import { EntryForm } from "../../entry-form";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function EntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const move = await getMove(s, id).catch(() => notFound());
  const draft = move.status === "draft";
  const [canPost, canReverse] = await Promise.all([userCan(s, "accounting.move", "post"), userCan(s, "accounting.move", "reverse")]);
  const review = draft ? null : await moveReview(s, id).catch(() => null);
  const [accounts, journals, dims, parties, outlets] = draft
    ? await Promise.all([listAccounts(s), listJournals(s), listDimensions(s), listParties(s, { pageSize: 500 }), outletChoices(s, catalogue, "accounting.move", "create")])
    : [[], [], [], { rows: [] }, []];
  return (
    <main>
      <PageHeader back={{ href: "/accounting/entries", label: t("Journal entries") }} title={move.number ?? t("Draft entry")} sub={<>{move.move_date} · {move.journal_code}{move.ref ? ` · ${move.ref}` : ""}</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "posted", label: t("Posted") }]} current={move.status} cancelled={undefined} />} />
      {draft ? (
        <div className="card">
          <EntryForm
            move={move}
            journals={journals.filter((j) => j.is_active).map((j) => ({ id: j.id, label: `${j.code} · ${j.name}` }))}
            outlets={outlets.map((o) => ({ id: o.id, label: o.name }))}
            accounts={accounts.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))}
            parties={parties.rows.map((p) => ({ id: p.id, label: p.name }))}
            dimensions={dims.map((d) => ({ id: d.id, name: d.name, values: d.values.filter((v) => v.is_active).map((v) => ({ id: v.id, label: v.name })) }))}
          />
        </div>
      ) : (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Account")}</th><th>{t("Customer / supplier")}</th><th style={{ textAlign: "right" }}>{t("Debit")}</th><th style={{ textAlign: "right" }}>{t("Credit")}</th><th>{t("Tags")}</th></tr></thead>
            <tbody>
              {move.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.account_code} {l.account_name}{l.description && <div className="muted">{l.description}</div>}</td>
                  <td>{l.party_name}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.debit) ? l.debit : ""}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.credit) ? l.credit : ""}</td>
                  <td><div className="chips">{l.tags.map((tg) => <span className="chip" key={`${tg.dimension_id}-${tg.value_id}`}>{tg.dimension}: {tg.value}{Number(tg.share) !== 100 ? ` ${Number(tg.share)}%` : ""}</span>)}</div></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={2}><strong>{t("Total")}</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{move.total_debit}</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{move.total_credit}</strong></td><td /></tr></tfoot>
          </table>
        </div>
      )}
      <div className="toolbar">
        {draft && canPost && <Form action={postEntryAction} submit={t("Post entry")} className=""><input type="hidden" name="id" value={move.id} /></Form>}
        {draft && <RowMenu><Form action={deleteEntryAction} submit={t("Delete draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={move.id} /></Form></RowMenu>}
        {!draft && review && <span className="badge ok">{t("Reviewed by {name} on {date}", { name: review.reviewed_by, date: review.reviewed_at.slice(0, 10) })}</span>}
        {!draft && canPost && (
          <Form action={reviewMoveAction} submit={review ? t("Take off review mark") : t("Mark as reviewed")} className="" tone={review ? "ghost" : "primary"}>
            <input type="hidden" name="id" value={move.id} /><input type="hidden" name="reviewed" value={review ? "0" : "1"} />
          </Form>
        )}
        {!draft && canReverse && !move.reverses_move_id && (
          <Form action={reverseEntryAction} submit={t("Reverse entry")} className="">
            <input type="hidden" name="id" value={move.id} />
            <label>{t("Reversal date")} <input type="date" name="date" /></label>
          </Form>
        )}
      </div>
    </main>
  );
}
