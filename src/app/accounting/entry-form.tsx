import type { MoveView } from "@modules/accounting/service";
import { Form } from "../ui/form";
import { EntryEditor, type DimensionOpt, type Opt } from "./entry-editor";
import { saveEntryAction } from "./actions";

export function EntryForm({ move, journals, outlets, accounts, parties, dimensions }: {
  move?: MoveView;
  journals: Opt[];
  outlets: Opt[];
  accounts: Opt[];
  parties: Opt[];
  dimensions: DimensionOpt[];
}) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Form action={saveEntryAction} submit={move ? "Save draft" : "Create draft"}>
      <input type="hidden" name="id" value={move?.id ?? ""} />
      <label>Journal<select name="journalId" defaultValue={move?.journal_id}>{journals.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></label>
      <label>Outlet<select name="outletId" defaultValue={move?.outlet_id}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
      <label>Date<input name="date" type="date" defaultValue={move?.move_date ?? today} required /></label>
      <label>Reference<input name="ref" defaultValue={move?.ref ?? ""} /></label>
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
          tags: Object.fromEntries(l.tags.map((t) => [t.dimension_id, t.value_id])),
        }))}
      />
      <label>Note<textarea name="narration" defaultValue={move?.narration ?? ""} rows={2} /></label>
    </Form>
  );
}
