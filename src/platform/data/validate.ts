import { z } from "zod";

/** Reusable input rules. Numbers travel as strings so no precision is lost; the database does the arithmetic. */
export const uuid = (msg = "Choose from the list.") => z.string().uuid(msg);

export const decimal = (opts: { int: number; frac: number; min?: "zero" | "positive"; message: string }) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => new RegExp(`^\\d{1,${opts.int}}(\\.\\d{1,${opts.frac}})?$`).test(v), opts.message)
    .refine((v) => opts.min !== "positive" || Number(v) > 0, opts.message);

export const quantity = decimal({ int: 17, frac: 6, min: "positive", message: "Enter a quantity greater than zero (up to 6 decimals)." });
export const unitPrice = decimal({ int: 14, frac: 4, message: "Enter a price like 12.50 (up to 4 decimals, not negative)." });
export const percent = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim() || "0")
  .refine((v) => /^\d{1,3}(\.\d{1,4})?$/.test(v) && Number(v) <= 100, "Enter a percentage between 0 and 100.");

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD.");
export const optionalDate = isoDate.optional().or(z.literal("").transform(() => undefined));
export const optionalText = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();

export function check<T>(schema: z.ZodType<T>, input: unknown, UserErrorCtor: new (m: string) => Error): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserErrorCtor(r.error.issues[0]?.message ?? "Check the details and try again.");
  return r.data;
}
