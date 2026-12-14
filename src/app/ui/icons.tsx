const P: Record<string, React.ReactNode> = {
  users: <><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" /><circle cx="17" cy="9" r="2.4" /><path d="M16.5 14.2c2.4.1 4 1.6 4.5 4.3" /></>,
  box: <><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" /><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" /></>,
  warehouse: <><path d="M3 10 12 4l9 6v10H3z" /><path d="M8 20v-6h8v6M8 17h8" /></>,
  cart: <><path d="M3 4h2.5l2 11h10l2-8H7" /><circle cx="9" cy="19" r="1.4" /><circle cx="17" cy="19" r="1.4" /></>,
  tag: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.3" /></>,
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
  book: <><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6" /></>,
  ship: <><path d="M3 15h18l-2.5 5h-13z" /><path d="M12 15V6M12 6l-4 4M12 6l4 4M5 9V3h5" /></>,
  snow: <><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" /><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2" /></>,
  truck: <><path d="M2 6h11v10H2zM13 9h4l4 4v3h-8" /><circle cx="7" cy="18" r="1.8" /><circle cx="17" cy="18" r="1.8" /></>,
  wrench: <><path d="M14.5 6a4 4 0 0 0 5 5l-9.8 9.8a2.1 2.1 0 0 1-3-3z" /><path d="M14.5 6a4 4 0 0 1 3.3-2.8L15.6 5.4l1 2.9 2.9 1 2.2-2.2A4 4 0 0 1 19.5 11" /></>,
  chart: <><path d="M4 20V4M4 20h16" /><path d="M8 16v-4M12 16V8M16 16v-6" /></>,
  note: <><path d="M5 3h10l4 4v14H5z" /><path d="M14 3v5h5M8 12h8M8 16h5" /></>,
  grid: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></>,
  chevron: <path d="m6 9 6 6 6-6" />,
  back: <path d="m15 6-6 6 6 6" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name] ?? P.grid}
    </svg>
  );
}

import { APP_GLYPHS } from "./app-glyphs";

/** The app's own icon: a flat colour tile with a one-idea white glyph. Source of truth is brand/build-app-icons.py. */
export function AppIcon({ name, size = 54 }: { name: string; size?: number }) {
  const g = APP_GLYPHS[name] ?? APP_GLYPHS.apps!;
  return (
    <svg className="app-icon" width={size} height={size} viewBox="0 0 256 256" role="img" aria-label={g.label}>
      <rect width="256" height="256" rx="58" fill={g.color} />
      <g fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: g.svg }} />
    </svg>
  );
}
