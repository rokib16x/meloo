export interface AllowedType { ext: string; mime: string; inline: boolean }

/** What may be uploaded. Nothing that a browser would run (HTML, SVG, scripts) is ever allowed. */
export const ALLOWED: AllowedType[] = [
  { ext: "pdf", mime: "application/pdf", inline: true },
  { ext: "png", mime: "image/png", inline: true },
  { ext: "jpg", mime: "image/jpeg", inline: true },
  { ext: "jpeg", mime: "image/jpeg", inline: true },
  { ext: "gif", mime: "image/gif", inline: true },
  { ext: "webp", mime: "image/webp", inline: true },
  { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", inline: false },
  { ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", inline: false },
  { ext: "pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", inline: false },
  { ext: "csv", mime: "text/csv", inline: false },
  { ext: "txt", mime: "text/plain", inline: false },
];

const startsWith = (b: Buffer, ...bytes: number[]) => bytes.every((x, i) => b[i] === x);

/** Does the content look like what the extension claims? A renamed program or web page is refused. */
export function contentMatches(ext: string, b: Buffer): boolean {
  switch (ext) {
    case "pdf": return b.subarray(0, 1024).includes("%PDF-");
    case "png": return startsWith(b, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "jpg": case "jpeg": return startsWith(b, 0xff, 0xd8, 0xff);
    case "gif": return b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a";
    case "webp": return b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
    case "docx": case "xlsx": case "pptx": return startsWith(b, 0x50, 0x4b, 0x03, 0x04);
    case "csv": case "txt": {
      if (b.includes(0)) return false;
      try { new TextDecoder("utf-8", { fatal: true }).decode(b); return true; } catch { return false; }
    }
    default: return false;
  }
}

export function sanitizeName(raw: string): string {
  const base = raw.replace(/\\/g, "/").split("/").pop() ?? "file";
  const clean = base.normalize("NFKC").replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  return (clean || "file").slice(0, 120);
}

export const extOf = (name: string): string => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
