"use client";

import { useT } from "@/i18n/client";

/** Drops a saved reply, with the ticket's details already filled in, into the answer box. */
export function ReplyPicker({ replies, target }: { replies: { id: string; name: string; text: string }[]; target: string }) {
  const t = useT();
  if (!replies.length) return null;
  return (
    <label>{t("Saved reply")}
      <select defaultValue="" onChange={(e) => {
        const r = replies.find((x) => x.id === e.target.value);
        const box = document.getElementById(target) as HTMLTextAreaElement | null;
        if (r && box) { box.value = box.value ? `${box.value}\n${r.text}` : r.text; box.focus(); }
        e.target.value = "";
      }}>
        <option value="">{t("Insert…")}</option>
        {replies.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    </label>
  );
}
