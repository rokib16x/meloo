"use client";

import { useEffect } from "react";

/** Registers the service worker (production only, so development hot reload is never cached). */
export function RegisterSw() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
      // After signing out, tills kept for offline use are forgotten so the next person on a shared device can't open them.
      if (location.pathname === "/login" && new URLSearchParams(location.search).has("signedout")) navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ type: "forget-tills" })).catch(() => {});
    }
  }, []);
  return null;
}
