"use client";

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";

type Mode = "auto" | "light" | "dark";
const KEY = "meloo.theme";

/** Light, dark, or follow the device. Remembered on this device; the page script in the layout applies it before first paint. */
export function ThemeSwitch({ className = "" }: { className?: string }) {
  const t = useT();
  const [mode, setMode] = useState<Mode>("auto");
  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (v === "light" || v === "dark") setMode(v);
    } catch {
      // storage blocked: stays on auto
    }
  }, []);
  const pick = (m: Mode) => {
    setMode(m);
    try {
      if (m === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, m);
    } catch {
      // not remembered, still applied now
    }
    if (m === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = m;
  };
  return (
    <div className={`lang ${className}`} role="group" aria-label={t("Appearance")}>
      {(["auto", "light", "dark"] as Mode[]).map((m) => (
        <button key={m} type="button" aria-pressed={m === mode} className={m === mode ? "on" : ""} onClick={() => pick(m)}>{m === "auto" ? t("Auto") : m === "light" ? t("Light") : t("Dark")}</button>
      ))}
    </div>
  );
}

/** Runs in the head, before anything is drawn, so the chosen theme never flashes the other one first. */
export const THEME_BOOT = `try{var v=localStorage.getItem("${KEY}");if(v==="light"||v==="dark")document.documentElement.dataset.theme=v}catch(e){}`;
