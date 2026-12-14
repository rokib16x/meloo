"use client";

import { useEffect } from "react";

/**
 * Keeps an open shift card on screen. The card is position: fixed so the scrolling schedule doesn't clip it; this puts it under its shift (above
 * when there is no room below), inside the window, and moves it with the page or the schedule as they scroll. One card is open at a time.
 */
export function CardPlacer() {
  useEffect(() => {
    const place = (d: HTMLDetailsElement) => {
      const card = d.querySelector<HTMLElement>(".gcard");
      const sum = d.querySelector("summary");
      if (!card || !sum) return;
      const r = sum.getBoundingClientRect();
      const w = card.offsetWidth, h = card.offsetHeight;
      const below = r.bottom + 4;
      const top = below + h > innerHeight - 8 && r.top - 4 - h >= 8 ? r.top - 4 - h : Math.max(8, Math.min(below, innerHeight - h - 8));
      card.style.top = `${Math.round(top)}px`;
      card.style.left = `${Math.round(Math.max(8, Math.min(r.left, innerWidth - w - 8)))}px`;
    };
    const open = () => [...document.querySelectorAll<HTMLDetailsElement>("details.gpill[open]")];
    const onToggle = (e: Event) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.classList.contains("gpill") || !d.open) return;
      for (const x of open()) if (x !== d) x.open = false;
      place(d);
    };
    const follow = () => open().forEach(place);
    document.addEventListener("toggle", onToggle, true);
    document.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => {
      document.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, []);
  return null;
}
