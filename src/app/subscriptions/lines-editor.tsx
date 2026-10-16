import { getT } from "@/i18n/server";
import type { SubLine } from "@modules/subscriptions/service";

/** A few rows to type into; rows left blank are ignored when saving. */
export async function LinesEditor({ lines = [] }: { lines?: SubLine[] }) {
  const t = await getT();
  const rows = Array.from({ length: Math.max(lines.length + 2, 4) }, (_, i) => lines[i]);
  return (
    <div className="scroll"><table className="data">
      <thead><tr><th>{t("What is billed")}</th><th>{t("Quantity")}</th><th>{t("Unit price")}</th><th>{t("Tax %")}</th></tr></thead>
      <tbody>{rows.map((l, i) => (
        <tr key={i}>
          <td><input name="lineDescription" defaultValue={l?.description ?? ""} maxLength={300} /></td>
          <td><input name="lineQty" inputMode="decimal" defaultValue={l?.qty ?? ""} style={{ width: 90 }} /></td>
          <td><input name="linePrice" inputMode="decimal" defaultValue={l?.unit_price ?? ""} style={{ width: 120 }} /></td>
          <td><input name="lineTax" inputMode="decimal" defaultValue={l?.tax_rate ?? ""} style={{ width: 80 }} /></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}
