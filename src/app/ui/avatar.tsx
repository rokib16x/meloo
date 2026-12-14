const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("");
const tone = (n: string) => [...n].reduce((a, c) => a + c.charCodeAt(0), 0) % 6;

/** A person's picture, or their initials on a colour that stays the same for that name. `fill` makes it cover its box (a card's photo column). */
export function Avatar({ name, photo, size = 40, fill = false }: { name: string; photo?: string | null; size?: number; fill?: boolean }) {
  const style = fill ? undefined : { width: size, height: size, fontSize: size * 0.42 };
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`pic${fill ? " fill" : ""}`} src={photo} alt={name} style={style} />;
  }
  return <span className={`pic ph t${tone(name)}${fill ? " fill" : ""}`} style={style} aria-label={name} role="img">{initials(name)}</span>;
}
