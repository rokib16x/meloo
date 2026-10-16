"use client";

import { useEffect, useRef } from "react";
import { useT } from "@/i18n/client";

/** A box to draw a signature in with a mouse or finger. The drawing travels as a hidden PNG field; leaving it empty is fine. */
export function SignaturePad({ name }: { name: string }) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const drawing = useRef(false);
  const drew = useRef(false);

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111";
    const at = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height] as const;
    };
    const down = (e: PointerEvent) => { drawing.current = true; c.setPointerCapture(e.pointerId); const [x, y] = at(e); ctx.beginPath(); ctx.moveTo(x, y); };
    const move = (e: PointerEvent) => { if (!drawing.current) return; const [x, y] = at(e); ctx.lineTo(x, y); ctx.stroke(); drew.current = true; };
    const up = () => { if (!drawing.current) return; drawing.current = false; if (drew.current && field.current) field.current.value = c.toDataURL("image/png"); };
    c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move); c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    return () => { c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); c.removeEventListener("pointercancel", up); };
  }, []);

  const clear = () => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    drew.current = false;
    if (field.current) field.current.value = "";
  };

  return (
    <div>
      <canvas ref={canvas} width={480} height={160} aria-label={t("Draw your signature here")} style={{ width: "100%", maxWidth: 480, height: 160, border: "1px solid var(--border-strong)", borderRadius: 6, touchAction: "none", background: "#fff" }} />
      <input ref={field} type="hidden" name={name} />
      <p><button type="button" className="btn ghost" onClick={clear}>{t("Clear")}</button> <span className="muted">{t("Drawing is optional. Typing your name below also signs.")}</span></p>
    </div>
  );
}
