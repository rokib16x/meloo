import { createParty, listParties, type PartyInput } from "@modules/contacts/service";
import { api, jsonBody } from "../util";

export const dynamic = "force-dynamic";
const SIZE = 100;

export const GET = (req: Request) =>
  api(req, async (s, page) => {
    const sp = new URL(req.url).searchParams;
    const role = sp.get("role");
    const { rows, total } = await listParties(s, { q: sp.get("q") ?? undefined, role: role === "customer" || role === "supplier" ? role : undefined, page, pageSize: SIZE });
    return { page, pageSize: SIZE, total, data: rows };
  });

/** Create a contact. Body fields as the contact form: name, and optionally kind, email, phone, taxId, addressLine, city, country, isCustomer, isSupplier. */
export const POST = (req: Request) => api(req, async (s) => ({ data: await createParty(s, (await jsonBody(req)) as unknown as PartyInput) }), { write: true, status: 201 });
