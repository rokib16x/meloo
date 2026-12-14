"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";

/**
 * The delivery address of a customer document: typed, or picked from the addresses kept on the customer. Follows the
 * customer chosen in the same form (`partyId`), so only that customer's addresses are offered.
 */
export function DeliveryAddressField({ addresses, defaultValue, initialParty }: { addresses: Record<string, { id: string; text: string }[]>; defaultValue: string; initialParty: string }) {
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  const [party, setParty] = useState(initialParty);
  const [value, setValue] = useState(defaultValue);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const sel = form.elements.namedItem("partyId") as HTMLSelectElement | null;
    if (sel && !initialParty) setParty(sel.value);
    const on = (e: Event) => {
      const el = e.target as HTMLSelectElement;
      if (el.name === "partyId") setParty(el.value);
    };
    form.addEventListener("change", on);
    return () => form.removeEventListener("change", on);
  }, [initialParty]);
  const mine = addresses[party] ?? [];
  return (
    <label>
      {t("Delivery address, if not the customer's")}
      {mine.length > 0 && (
        <select aria-label={t("Saved delivery addresses")} value="" onChange={(e) => e.target.value && setValue(e.target.value)} style={{ marginBottom: 6 }}>
          <option value="">{t("Pick a saved address…")}</option>
          {mine.map((a) => <option key={a.id} value={a.text}>{a.text}</option>)}
        </select>
      )}
      <input ref={ref} name="deliveryAddress" maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} />
    </label>
  );
}
