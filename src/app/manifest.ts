import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Meloo",
    short_name: "Meloo",
    description: "One simple system for shops, kitchens, pharmacies, warehouses and studios.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0f8f6f",
    icons: [{ src: "/brand/meloo-symbol.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
