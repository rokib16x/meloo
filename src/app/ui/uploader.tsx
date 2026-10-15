"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useT } from "@/i18n/client";

export function Uploader(props: { mode: "add"; entity: string; recordId: string } | { mode: "remove"; fileId: string }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const done = async (res: Response) => {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setMsg(body.error ?? t("Something went wrong."));
    else { setMsg(""); router.refresh(); }
    setBusy(false);
  };

  if (props.mode === "remove") {
    return (
      <button type="button" className="btn ghost small" disabled={busy} onClick={() => { if (!confirm(t("Remove this file?"))) return; setBusy(true); void fetch(`/api/files/${props.fileId}`, { method: "DELETE" }).then(done); }}>{t("Remove")}</button>
    );
  }
  return (
    <div className="upload">
      <input ref={input} type="file" aria-label={t("Choose a file")} accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.docx,.xlsx,.pptx,.csv,.txt" />
      <button type="button" className="btn ghost small" disabled={busy} style={{ marginLeft: 0 }} onClick={() => {
        const f = input.current?.files?.[0];
        if (!f) { setMsg(t("Choose a file first.")); return; }
        const fd = new FormData();
        fd.set("entity", props.entity); fd.set("recordId", props.recordId); fd.set("file", f);
        setBusy(true);
        void fetch("/api/files", { method: "POST", body: fd }).then(async (r) => { await done(r); if (r.ok && input.current) input.current.value = ""; });
      }}>{busy ? t("Uploading…") : t("Attach")}</button>
      {msg && <p role="alert" className="badge bad msg">{msg}</p>}
    </div>
  );
}
