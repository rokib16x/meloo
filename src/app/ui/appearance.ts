/** The text a person can choose for themselves: the font and how big it is. Kept on this device, like the theme. */
export const THEME_KEY = "meloo.theme";
/** Runs in the head, before anything is drawn, so the chosen theme never flashes the other one first. (Lives here, not in the client file, so the server can print it.) */
export const THEME_BOOT = `try{var v=localStorage.getItem("${THEME_KEY}");if(v==="light"||v==="dark")document.documentElement.dataset.theme=v}catch(e){}`;
export const FONT_KEY = "meloo.font";
export const SIZE_KEY = "meloo.size";

export const FONTS = [
  { key: "system", label: "System font", note: "The default", href: null },
  { key: "satoshi", label: "Satoshi", note: "Meloo's own typeface", href: null },
  { key: "inter", label: "Inter", note: "Neutral and very clear on screens", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" },
  { key: "atkinson", label: "Atkinson Hyperlegible", note: "Made to be easy to tell letters apart", href: "https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap" },
  { key: "serif", label: "Serif", note: "A classic reading face", href: "https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@400;500;600;700&display=swap" },
] as const;
export const SIZES = [{ key: "small", label: "Small" }, { key: "normal", label: "Normal" }, { key: "large", label: "Large" }, { key: "xl", label: "Extra large" }] as const;

export type FontKey = (typeof FONTS)[number]["key"];
export type SizeKey = (typeof SIZES)[number]["key"];

/** Runs in the head before anything is drawn: applies the saved font and size, and loads the font file if it is not a built-in one. */
export const APPEARANCE_BOOT = `try{var d=document.documentElement,f=localStorage.getItem("${FONT_KEY}"),z=localStorage.getItem("${SIZE_KEY}");var H=${JSON.stringify(Object.fromEntries(FONTS.filter((x) => x.href).map((x) => [x.key, x.href])))};if(f&&f!=="system"){d.dataset.font=f;if(H[f]){var l=document.createElement("link");l.rel="stylesheet";l.href=H[f];document.head.appendChild(l)}}if(z&&z!=="normal")d.dataset.size=z}catch(e){}`;
