#!/usr/bin/env python3
"""Builds the Meloo app icon family: public/brand/apps/<name>.svg and src/app/ui/app-glyphs.ts.

Construction (after the logo-design skill's SVG rules): 256 canvas, squircle tile r=58, one flat colour per app,
white glyph inside a 128-unit box centred on the tile, monoline 14-unit strokes with round caps and joins,
exact angles (0/30/45/60/90), one idea per mark. Strokes are kept (flagged for outlining before print use).
Run: python3 brand/build-app-icons.py
"""
import json, math, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SW = 14

def c(cx, cy, r, extra=""):
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" {extra}/>'

def spokes(cx, cy, r0, r1, n, off=0):
    out = []
    for i in range(n):
        a = math.radians(off + i * 360 / n)
        out.append(f'M{cx + r0 * math.cos(a):.1f} {cy + r0 * math.sin(a):.1f}L{cx + r1 * math.cos(a):.1f} {cy + r1 * math.sin(a):.1f}')
    return "".join(out)

def snow():
    d = ""
    for deg in (90, 30, 150):
        a = math.radians(deg)
        dx, dy = 62 * math.cos(a), 62 * math.sin(a)
        d += f"M{128 - dx:.1f} {128 - dy:.1f}L{128 + dx:.1f} {128 + dy:.1f}"
    return f'<path d="{d}"/>'

# name -> (label, colour, glyph builder taking the tile colour for knock-outs)
ICONS = {
    "sales": ("Sales", "#d6455d", lambda k: '<path d="M76 76H146L190 128L146 180H76Z"/>' + c(108, 128, 9, 'fill="#fff" stroke="none"')),
    "contacts": ("Contacts", "#5b4bdb", lambda k: c(128, 100, 26) + '<path d="M76 188C76 158 98 142 128 142C158 142 180 158 180 188"/>'),
    "catalog": ("Products", "#0f8f6f", lambda k: '<path d="M128 64L184 96V160L128 192L72 160V96Z"/><path d="M72 96L128 128L184 96M128 128V192"/>'),
    "inventory": ("Inventory", "#c9731a", lambda k: '<rect x="70" y="120" width="50" height="50" rx="9"/><rect x="136" y="120" width="50" height="50" rx="9"/><rect x="103" y="62" width="50" height="50" rx="9"/>'),
    "purchase": ("Purchasing", "#1f5bb8", lambda k: '<path d="M78 102H178L170 190H86Z"/><path d="M104 102V92A24 24 0 0 1 152 92V102"/>'),
    "billing": ("Invoicing", "#7a4fd0", lambda k: '<path d="M84 64H172V192L150 178L128 192L106 178L84 192Z"/><path d="M106 100H150M106 126H150M106 152H132"/>'),
    "accounting": ("Accounting", "#0e7a8a", lambda k: '<rect x="76" y="64" width="104" height="128" rx="14"/><path d="M110 64V192M134 104H158M134 132H158"/>'),
    "imports": ("Imports", "#2b6cb0", lambda k: '<path d="M64 152H192L172 188H84Z"/><rect x="84" y="116" width="32" height="26" rx="6"/><rect x="124" y="116" width="32" height="26" rx="6"/><rect x="104" y="80" width="32" height="26" rx="6"/>'),
    "coldstorage": ("Cold storage", "#3a8fd8", lambda k: snow()),
    "fleet": ("Fleet", "#b45309", lambda k: f'<rect x="58" y="86" width="90" height="70" rx="10"/><path d="M148 110H176L196 136V156H148"/>' + c(98, 168, 15, f'fill="{k}"') + c(172, 168, 15, f'fill="{k}"')),
    "assets": ("Assets", "#6b6b2a", lambda k: '<ellipse cx="128" cy="98" rx="48" ry="18"/><path d="M80 98V128A48 18 0 0 0 176 128V98M80 128V158A48 18 0 0 0 176 158V128"/>'),
    "coldchain": ("Cold chain reports", "#1b1740", lambda k: '<rect x="76" y="132" width="24" height="52" rx="7" fill="#fff"/><rect x="116" y="100" width="24" height="84" rx="7" fill="#fff"/><rect x="156" y="68" width="24" height="116" rx="7" fill="#fff"/>'),
    "apps": ("Apps", "#5e5a75", lambda k: '<rect x="72" y="72" width="50" height="50" rx="13"/><rect x="134" y="72" width="50" height="50" rx="13"/><rect x="72" y="134" width="50" height="50" rx="13"/><rect x="134" y="134" width="50" height="50" rx="13" fill="#fff"/>'),
    "settings": ("Settings", "#5e5a75", lambda k: c(128, 128, 22) + c(128, 128, 46) + f'<path stroke-width="22" d="{spokes(128, 128, 56, 60, 8, 22.5)}"/>'),
    "pos": ("Point of sale", "#2f9e44", lambda k: '<rect x="74" y="64" width="108" height="52" rx="12"/><path d="M92 116V140H164V116"/><rect x="72" y="140" width="112" height="52" rx="12"/><path d="M98 166H116M140 166H158"/>'),
    "restaurant": ("Restaurant", "#e8590c", lambda k: c(128, 128, 44) + c(128, 128, 22) + '<path d="M70 70V110M82 70V110M94 70V110M70 110Q82 124 94 110M82 110V190M178 70Q166 90 166 118H178V190"/>'),
    "retail": ("Retail", "#d9480f", lambda k: '<path d="M72 96H184L176 188H80Z"/><path d="M98 96V88A30 30 0 0 1 158 88V96"/><path d="M104 130V156M120 130V156M136 130V156M152 130V156" stroke-width="10"/>'),
    "pharmacy": ("Pharmacy", "#0ca678", lambda k: '<rect x="72" y="104" width="112" height="60" rx="30" transform="rotate(-35 128 134)"/><path d="M108 96L148 172" transform="rotate(0 128 134)"/><path d="M178 78V114M160 96H196" stroke-width="12"/>'),
    "chain": ("Chain", "#364fc7", lambda k: c(128, 84, 20) + c(80, 170, 20) + c(176, 170, 20) + '<path d="M118 102L92 152M138 102L164 152M102 170H154"/>'),
    "interior": ("Interior projects", "#a0522d", lambda k: '<rect x="76" y="84" width="104" height="52" rx="16"/><path d="M64 120V164H192V120"/><rect x="64" y="130" width="128" height="34" rx="12"/><path d="M84 164V184M172 164V184"/>'),
    "approvals": ("Approvals", "#2b8a3e", lambda k: '<path d="M128 62L186 84V128C186 160 162 182 128 196C94 182 70 160 70 128V84Z"/><path d="M102 128L122 148L158 106"/>'),
    "notes": ("Notes", "#e0a100", lambda k: '<path d="M82 64H148L178 94V192H82Z"/><path d="M148 64V94H178M104 132H156M104 158H146"/>'),
}

def tile(name, label, colour, glyph):
    g = glyph(colour)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-labelledby="t">'
            f'<title id="t">{label} icon</title><rect width="256" height="256" rx="58" fill="{colour}"/>'
            f'<g fill="none" stroke="#fff" stroke-width="{SW}" stroke-linecap="round" stroke-linejoin="round">{g}</g></svg>\n')

def main():
    out = ROOT / "public/brand/apps"
    out.mkdir(parents=True, exist_ok=True)
    ts = ["// Generated by brand/build-app-icons.py. Do not edit by hand.", "export const APP_GLYPHS: Record<string, { label: string; color: string; svg: string }> = {"]
    for name, (label, colour, glyph) in ICONS.items():
        (out / f"{name}.svg").write_text(tile(name, label, colour, glyph))
        ts.append(f"  {json.dumps(name)}: {{ label: {json.dumps(label)}, color: {json.dumps(colour)}, svg: {json.dumps(glyph(colour))} }},")
    ts.append("};\n")
    (ROOT / "src/app/ui/app-glyphs.ts").write_text("\n".join(ts))
    print("wrote", len(ICONS), "icons")

main()
