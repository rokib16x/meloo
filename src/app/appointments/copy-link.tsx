"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

/** A button that copies a booking address and says so for a moment. The address stays visible beside it for copying by hand. */
export function CopyLink({ url, label }: { url: string; label?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch { /* clipboard blocked: the address is on screen */ }
  };
  return (
    <button type="button" className="btn ghost small" onClick={copy} aria-live="polite">{done ? t("Copied") : (label ?? t("Copy link"))}</button>
  );
}
