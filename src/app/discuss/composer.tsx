"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import { sendAction } from "./actions";

/** The message box (Enter sends, Shift+Enter makes a new line), and a quiet refresh every few seconds so new messages appear while the page is open. */
export function Composer({ channelId, canWrite }: { channelId: string; canWrite: boolean }) {
  const t = useT();
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 5000);
    return () => clearInterval(id);
  }, [router]);
  useEffect(() => { document.querySelector(".chat-log")?.scrollTo({ top: 1e9 }); });

  const send = () => {
    const body = text.trim();
    if (!body) return;
    start(async () => {
      const r = await sendAction(channelId, body);
      if (!r.ok) return setError(r.message ?? "");
      setError("");
      setText("");
      router.refresh();
      box.current?.focus();
    });
  };
  if (!canWrite) return <p className="muted chat-compose">{t("Join the channel to write in it.")}</p>;
  return (
    <form className="chat-compose" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <textarea ref={box} rows={2} value={text} maxLength={4000} placeholder={t("Write a message…")} aria-label={t("Write a message…")} disabled={pending}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
      <button className="btn" disabled={pending || !text.trim()}>{t("Send")}</button>
      {error && <span className="badge bad msg" role="alert">{error}</span>}
    </form>
  );
}
