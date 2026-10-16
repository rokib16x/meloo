"use client";

import { useEffect, useState } from "react";

/** A clock that counts up from a start time, for work that is under way (shop floor, timers). */
export function Elapsed({ since }: { since: string }) {
  const start = new Date(since).getTime();
  const [now, setNow] = useState(start);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = Math.max(Math.floor((now - start) / 1000), 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return <time className="elapsed" dateTime={`PT${s}S`}>{p(Math.floor(s / 3600))}:{p(Math.floor((s % 3600) / 60))}:{p(s % 60)}</time>;
}
