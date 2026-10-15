"use client";

import { useT } from "@/i18n/client";

/** Opens the browser's print dialog; choosing "Save as PDF" there makes a PDF. The page's print styles hide menus and buttons. */
export function PrintButton() {
  const t = useT();
  return <button type="button" className="btn ghost no-print" onClick={() => window.print()}>{t("Print or save as PDF")}</button>;
}
