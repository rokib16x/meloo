import { headers } from "next/headers";

/**
 * Who is calling, from a request's headers. Behind a reverse proxy the address is in X-Forwarded-For; trusting that header when there is
 * no proxy would let anyone pick their own address and dodge the limit, so it is only read when MELOO_TRUST_PROXY=true.
 */
export function addressFrom(h: Headers): string {
  if (process.env.MELOO_TRUST_PROXY === "true") {
    const first = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (first) return first;
    const real = h.get("x-real-ip");
    if (real) return real;
  }
  return "direct";
}

/** The same, for server components and actions, which read the current request's headers. */
export async function clientAddress(): Promise<string> {
  return addressFrom(await headers());
}
