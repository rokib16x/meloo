"use client";

import dynamic from "next/dynamic";

// three.js is large and purely decorative: load it after the page is interactive and never on the server.
export const HeroSceneLazy = dynamic(() => import("./hero-scene").then((m) => m.HeroScene), { ssr: false });
