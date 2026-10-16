import { defineResource } from "@/platform/api/resource";
import { createParty, deleteParty, updateParty, type PartyInput } from "./service";
import { getRecord } from "@/platform/api/engine";

const WRITABLE = ["kind", "name", "legalName", "email", "phone", "taxId", "addressLine", "city", "country", "isCustomer", "isSupplier", "isActive", "notes"] as const;

/** A change sends only what changed; the service wants the whole form, so the rest is filled from what is stored. */
export const contacts = defineResource({
  name: "contacts", singular: "contact", title: "Contacts", entity: "contacts.party", table: "party", label: "name",
  fields: {
    kind: { type: "enum", enum: ["person", "company"] },
    name: { type: "text", required: true },
    legalName: { type: "text", column: "legal_name" },
    email: { type: "text" },
    phone: { type: "text" },
    taxId: { type: "text", column: "tax_id", description: "BIN or TIN" },
    addressLine: { type: "text", column: "address_line" },
    city: { type: "text" },
    country: { type: "text", description: "Two-letter code, like BD" },
    isCustomer: { type: "boolean", column: "is_customer" },
    isSupplier: { type: "boolean", column: "is_supplier" },
    isActive: { type: "boolean", column: "is_active" },
    notes: { type: "text" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.email", "r.phone", "r.tax_id", "r.legal_name"],
  defaultSort: "name",
  activeField: "is_active",
  events: ["created", "updated", "deleted"],
  create: (ctx, body) => createParty(ctx, body as PartyInput),
  update: async (ctx, id, body) => {
    const cur = await getRecord(ctx, contacts, id);
    const merged: Record<string, unknown> = {};
    for (const k of WRITABLE) if (cur[k] !== undefined) merged[k] = cur[k];
    return updateParty(ctx, id, { ...merged, ...body } as PartyInput);
  },
  remove: (ctx, id) => deleteParty(ctx, id),
});
