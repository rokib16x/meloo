import type { MoveView } from "@modules/accounting/service";
import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { EntryEditor, type DimensionOpt, type Opt } from "./entry-editor";
import { saveEntryAction } from "./actions";

export async function EntryForm({ move, journals, outlets, accounts, parties, dimensions }: {
  move?: MoveView;
  journals: Opt[];
  outlets: Opt[];
  accounts: Opt[];
  parties: Opt[];
  dimensions: DimensionOpt[];
}) {
  const t = await getT();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Form action={saveEntryAction} submit={move ? t("Save draft") : t("Create draft")}>
      <input type="hidden" name="id" value={move?.id ?? ""} />
      <label>{t("Journal")}<select name="journalId" defaultValue={move?.journal_id}>{journals.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></label>
      <label>{t("Outlet")}<select name="outletId" defaultValue={move?.outlet_id}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
      <label>{t("Date")}<input name="date" type="date" defaultValue={move?.move_date ?? today} required /></label>
      <label>{t("Reference")}<input name="ref" defaultValue={move?.ref ?? ""} /></label>
      <EntryEditor
        accounts={accounts}
        parties={parties}
        dimensions={dimensions}
        initial={(move?.lines ?? []).map((l) => ({
          accountId: l.account_id,
          partyId: l.party_id ?? "",
          debit: Number(l.debit) ? l.debit : "",
          credit: Number(l.credit) ? l.credit : "",
          description: l.description ?? "",
          tags: Object.fromEntries(l.tags.filter((tg) => Number(tg.share) === 100).map((tg) => [tg.dimension_id, tg.value_id])),
          // A category split across several tags opens as a split.
          split: Object.fromEntries(
            [...new Set(l.tags.filter((tg) => Number(tg.share) !== 100).map((tg) => tg.dimension_id))].map((d) => [d, l.tags.filter((tg) => tg.dimension_id === d).map((tg) => ({ valueId: tg.value_id, share: String(Number(tg.share)) }))]),
          ),
        }))}
      />
      <label>{t("Note")}<textarea name="narration" defaultValue={move?.narration ?? ""} rows={2} /></label>
    </Form>
  );
}
