import "@modules/index";
import { listParties } from "@modules/contacts/service";
import { csvResponse } from "../route-util";

export const dynamic = "force-dynamic";

export const GET = () =>
  csvResponse("contacts", async (s) => {
    const out: unknown[][] = [];
    for (let page = 1; page < 200; page++) {
      const { rows } = await listParties(s, { includeInactive: true, page, pageSize: 500 });
      for (const p of rows) out.push([p.name, p.kind, p.legal_name, p.email, p.phone, p.tax_id, p.address_line, p.city, p.country, p.is_customer ? "yes" : "no", p.is_supplier ? "yes" : "no", p.is_active ? "yes" : "no"]);
      if (rows.length < 500) break;
    }
    return { header: ["name", "kind", "legal_name", "email", "phone", "tax_id", "address", "city", "country", "customer", "supplier", "active"], rows: out };
  });
