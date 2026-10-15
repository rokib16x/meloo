import type { Party } from "@modules/contacts/service";
import { Form } from "../ui/form";
import { saveContactAction } from "./actions";

export function ContactForm({ party, readOnly }: { party?: Party; readOnly?: boolean }) {
  return (
    <Form action={saveContactAction} submit={party ? "Save" : "Add contact"}>
      <input type="hidden" name="id" value={party?.id ?? ""} />
      <fieldset disabled={readOnly} style={{ display: "grid", gap: 16, border: 0, padding: 0 }}>
        <label>
          Name
          <input name="name" defaultValue={party?.name ?? ""} required />
        </label>
        <label>
          Type
          <select name="kind" defaultValue={party?.kind ?? "company"}>
            <option value="company">Company</option>
            <option value="person">Person</option>
          </select>
        </label>
        <div className="checks">
          <label>
            <input type="checkbox" name="isCustomer" value="yes" defaultChecked={party?.is_customer ?? true} /> Customer
          </label>
          <label>
            <input type="checkbox" name="isSupplier" value="yes" defaultChecked={party?.is_supplier ?? false} /> Supplier
          </label>
          <label>
            <input type="checkbox" name="isActive" value="yes" defaultChecked={party?.is_active ?? true} /> Active
          </label>
        </div>
        <label>
          Legal name (if different)
          <input name="legalName" defaultValue={party?.legal_name ?? ""} />
        </label>
        <label>
          Email
          <input name="email" type="email" defaultValue={party?.email ?? ""} />
        </label>
        <label>
          Phone
          <input name="phone" type="tel" defaultValue={party?.phone ?? ""} />
        </label>
        <label>
          BIN / TIN
          <input name="taxId" defaultValue={party?.tax_id ?? ""} />
        </label>
        <label>
          Address
          <input name="addressLine" defaultValue={party?.address_line ?? ""} />
        </label>
        <label>
          City
          <input name="city" defaultValue={party?.city ?? ""} />
        </label>
        <label>
          Country (2 letters)
          <input name="country" defaultValue={party?.country ?? "BD"} maxLength={2} />
        </label>
        <label>
          Notes
          <textarea name="notes" defaultValue={party?.notes ?? ""} rows={3} />
        </label>
      </fieldset>
    </Form>
  );
}
