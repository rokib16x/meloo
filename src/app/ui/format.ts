/** Display only: put thousands separators into a decimal string from the database ("1234567.50" → "1,234,567.50").
 * Works on the text, never on a JavaScript number, so large amounts keep every digit. Anything that is not a plain number is returned as it is. */
export function groupDigits(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value).trim();
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(s);
  if (!m) return s;
  return `${m[1]}${m[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${m[3] ?? ""}`;
}
