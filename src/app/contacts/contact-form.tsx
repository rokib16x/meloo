import type { Party } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { saveContactAction } from "./actions";

export async function ContactForm({ party, readOnly, access }: { party?: Party; readOnly?: boolean; access?: { hidden: string[]; locked: string[] } }) {
  const t = await getT();
  const hidden = (f: string) => access?.hidden.includes(f) ?? false;
  const locked = (f: string) => access?.locked.includes(f) ?? false;
  return (
    <Form action={saveContactAction} submit={party ? t("Save") : t("Add contact")}>
      <input type="hidden" name="id" value={party?.id ?? ""} />
      <fieldset disabled={readOnly} style={{ display: "grid", gap: 16, border: 0, padding: 0 }}>
        <label>
          {t("Name")}
          <input name="name" defaultValue={party?.name ?? ""} required />
        </label>
        <label>
          {t("Type")}
          <select name="kind" defaultValue={party?.kind ?? "company"}>
            <option value="company">{t("Company")}</option>
            <option value="person">{t("Person")}</option>
          </select>
        </label>
        <div className="checks">
          <label>
            <input type="checkbox" name="isCustomer" value="yes" defaultChecked={party?.is_customer ?? true} /> {t("Customer")}
          </label>
          <label>
            <input type="checkbox" name="isSupplier" value="yes" defaultChecked={party?.is_supplier ?? false} /> {t("Supplier")}
          </label>
          <label>
            <input type="checkbox" name="isActive" value="yes" defaultChecked={party?.is_active ?? true} /> {t("Active")}
          </label>
        </div>
        <label>
          {t("Legal name (if different)")}
          <input name="legalName" defaultValue={party?.legal_name ?? ""} />
        </label>
        {!hidden("email") && (
          <label>
            {t("Email")}
            <input name="email" type="email" defaultValue={party?.email ?? ""}  disabled={locked("email")} />
          </label>
        )}
        {!hidden("phone") && (
          <label>
            {t("Phone")}
            <input name="phone" type="tel" defaultValue={party?.phone ?? ""}  disabled={locked("phone")} />
          </label>
        )}
        {!hidden("tax_id") && (
          <label>
            {t("BIN / TIN")}
            <input name="taxId" defaultValue={party?.tax_id ?? ""}  disabled={locked("tax_id")} />
          </label>
        )}
        <label>
          {t("Address")}
          <input name="addressLine" defaultValue={party?.address_line ?? ""} />
        </label>
        <label>
          {t("City")}
          <input name="city" defaultValue={party?.city ?? ""} />
        </label>
        <label>
          {t("Country (2 letters)")}
          <input name="country" defaultValue={party?.country ?? "BD"} maxLength={2} />
        </label>
        <label>
          {t("Notes")}
          <textarea name="notes" defaultValue={party?.notes ?? ""} rows={3} />
        </label>
      </fieldset>
    </Form>
  );
}
