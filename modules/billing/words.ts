/**
 * Amounts in words for cheques and printed invoices, counted the South Asian way (thousand, lakh, crore):
 * "1234567.50" -> "Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven Taka and Fifty Paisa Only".
 * Works on the amount's text, digit by digit, so no money passes through a float.
 */
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!;
  const t = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${t}-${ONES[n % 10]}` : t;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", rest ? belowHundred(rest) : ""].filter(Boolean).join(" ");
}

/** A whole number given as digits, in words; crores above 99 repeat ("One Hundred Crore"). */
export function integerInWords(digits: string): string {
  const s = digits.replace(/^0+/, "");
  if (!s) return "Zero";
  if (!/^\d+$/.test(s) || s.length > 15) throw new Error("not a whole number this can spell");
  const crore = s.length > 7 ? s.slice(0, -7) : "";
  const rest = s.slice(-7).padStart(7, "0");
  const lakh = Number(rest.slice(0, 2));
  const thousand = Number(rest.slice(2, 4));
  const hundreds = Number(rest.slice(4));
  return [
    crore ? `${integerInWords(crore)} Crore` : "",
    lakh ? `${belowHundred(lakh)} Lakh` : "",
    thousand ? `${belowHundred(thousand)} Thousand` : "",
    hundreds ? belowThousand(hundreds) : "",
  ].filter(Boolean).join(" ");
}

const UNITS: Record<string, [string, string]> = { BDT: ["Taka", "Paisa"], USD: ["Dollars", "Cents"], EUR: ["Euros", "Cents"], GBP: ["Pounds", "Pence"], INR: ["Rupees", "Paise"] };

/** "250.05" -> "Two Hundred Fifty Taka and Five Paisa Only". Currency: a three-letter code, the base currency (Taka) when left out. */
export function amountInWords(amount: string, currency?: string | null): string {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error("not an amount");
  const [main, sub] = UNITS[currency ?? "BDT"] ?? [currency ?? "", "Cents"];
  const cents = Number((m[3] ?? "").padEnd(2, "0"));
  // One Dollar, but One Taka (Taka has no plural).
  const unit = m[2]!.replace(/^0+/, "") === "1" && main.endsWith("s") ? main.slice(0, -1) : main;
  const words = `${integerInWords(m[2]!)} ${unit}`.trim() + (cents ? ` and ${belowHundred(cents)} ${sub}` : "");
  return `${m[1] ? "Minus " : ""}${words} Only`;
}
