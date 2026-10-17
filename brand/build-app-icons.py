#!/usr/bin/env python3
"""Builds the Meloo app icon family: public/brand/apps/<name>.svg and src/app/ui/app-glyphs.ts.

Design system (after the logo-design skill): a 256 squircle tile in one flat colour per app; a solid, filled glyph (no hairlines)
inside a 128-unit box; one idea per mark. Every glyph uses the same three-tone palette taken from its tile, like the Meloo mark's
three-colour bars: F = white, M = a light tint, L = a lighter-than-tile mid tone, K = the tile colour itself (for cut-outs and
the thin gaps that separate overlapping shapes). No gradients, no filters, no text. Rounded corners come from a round-join stroke
in the same colour as the fill (flagged: outline them before print use).
Run: python3 brand/build-app-icons.py
"""
import json, math, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


def mix(hex_a, hex_b, t):
    a = [int(hex_a[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(hex_b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(a[i] + (b[i] - a[i]) * t):02x}" for i in range(3))


class P:
    """The three tones and the cut colour for one tile."""

    def __init__(self, tile):
        self.K = tile
        self.F = "#ffffff"
        self.M = mix(tile, "#ffffff", 0.82)
        self.L = mix(tile, "#ffffff", 0.52)


def rr(x, y, w, h, r, fill, extra=""):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" {extra}/>'


def circ(cx, cy, r, fill, extra=""):
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" {extra}/>'


def poly(points, fill, round_=8, gap=None, gap_w=0):
    pts = " ".join(f"{x},{y}" for x, y in points)
    stroke = gap if gap else fill
    sw = gap_w if gap else round_
    return f'<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round"/>'


def path(d, fill, round_=0, stroke=None, extra=""):
    s = f'stroke="{stroke or fill}" stroke-width="{round_}" stroke-linejoin="round"' if round_ or stroke else ""
    return f'<path d="{d}" fill="{fill}" {s} {extra}/>'


def line(d, colour, w, extra=""):
    return f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" {extra}/>'


def sales(p):
    tag = [(72, 96), (136, 96), (182, 132), (136, 168), (72, 168)]
    back = [(x - 14, y - 22) for x, y in tag]
    return (poly(back, p.L, 14) + poly(tag, p.F, 14, gap=p.K, gap_w=0) + poly(tag, p.F, 14)
            + circ(98, 132, 10, p.K))


def contacts(p):
    return (circ(170, 96, 21, p.L) + path("M134 172C136 140 154 128 172 128C196 128 212 144 214 172Z", p.L, 6)
            + circ(112, 100, 28, p.F, f'stroke="{p.K}" stroke-width="8"')
            + path("M64 196C64 160 86 144 112 144C138 144 160 160 160 196Z", p.F, 8, stroke=p.F))


def catalog(p):
    g = f'stroke="{p.K}" stroke-width="5" stroke-linejoin="round"'
    return (f'<polygon points="128,60 192,94 128,128 64,94" fill="{p.F}" {g}/>'
            f'<polygon points="64,94 128,128 128,198 64,164" fill="{p.L}" {g}/>'
            f'<polygon points="192,94 128,128 128,198 192,164" fill="{p.M}" {g}/>')


def inventory(p):
    return rr(64, 128, 60, 60, 13, p.F) + rr(132, 128, 60, 60, 13, p.M) + rr(98, 62, 60, 60, 13, p.L) + circ(128, 158, 0.1, p.K)


def purchase(p):
    return (poly([(64, 132), (92, 100), (164, 100), (192, 132)], p.L, 12)
            + rr(66, 128, 124, 64, 14, p.F)
            + rr(121, 56, 14, 44, 7, p.F) + poly([(100, 84), (156, 84), (128, 118)], p.F, 12, gap=p.K, gap_w=0)
            + rr(98, 156, 60, 12, 6, p.K))


def billing(p):
    body = "M84 62H172V196L157 186L142 196L128 186L114 196L99 186L84 196Z"
    return (path(body, p.F, 8) + rr(102, 94, 52, 11, 5.5, p.K) + rr(102, 120, 52, 11, 5.5, p.K) + rr(102, 146, 32, 11, 5.5, p.K)
            + circ(170, 168, 22, p.L, f'stroke="{p.K}" stroke-width="7"'))


def accounting(p):
    keys = "".join(circ(x, y, 9.5, p.K) for y in (136, 164) for x in (102, 128))
    return (rr(74, 60, 108, 138, 20, p.F) + rr(92, 78, 72, 30, 9, p.K) + keys + rr(147, 126, 20, 48, 10, p.L))


def imports(p):
    return (poly([(60, 154), (196, 154), (176, 190), (80, 190)], p.F, 10)
            + rr(70, 116, 42, 32, 7, p.L) + rr(118, 116, 42, 32, 7, p.M) + rr(94, 80, 42, 30, 7, p.M) + rr(166, 116, 26, 32, 7, p.L))


def coldstorage(p):
    bars = "".join(rr(119, 56, 18, 144, 9, p.F, f'transform="rotate({a} 128 128)"') for a in (0, 60, 120))
    return bars + circ(128, 128, 18, p.K) + circ(128, 128, 8, p.F)


def fleet(p):
    return (rr(58, 82, 90, 76, 12, p.F)
            + path("M152 104H178L204 134V158H152Z", p.F, 10)
            + poly([(162, 114), (176, 114), (190, 132), (162, 132)], p.K, 4)
            + circ(94, 166, 21, p.M, f'stroke="{p.K}" stroke-width="7"') + circ(94, 166, 7, p.K)
            + circ(172, 166, 21, p.M, f'stroke="{p.K}" stroke-width="7"') + circ(172, 166, 7, p.K))


def assets(p):
    return rr(68, 66, 120, 36, 18, p.L) + rr(68, 110, 120, 36, 18, p.M) + rr(68, 154, 120, 36, 18, p.F) + circ(168, 172, 7, p.K)


def coldchain(p):
    return (rr(70, 140, 30, 50, 11, p.L) + rr(113, 104, 30, 86, 11, p.M) + rr(156, 62, 30, 128, 11, p.F)
            + circ(171, 48, 0.1, p.K))


def apps(p):
    return rr(66, 66, 60, 60, 17, p.F) + rr(134, 66, 60, 60, 17, p.L) + rr(66, 134, 60, 60, 17, p.L) + circ(164, 164, 31, p.F)


def settings(p):
    teeth = "".join(rr(114, 56, 28, 40, 9, p.F, f'transform="rotate({a} 128 128)"') for a in range(0, 360, 45))
    return teeth + circ(128, 128, 52, p.F) + circ(128, 128, 24, p.K) + circ(128, 128, 9, p.L)


def pos(p):
    return (rr(70, 58, 116, 86, 18, p.F) + rr(86, 74, 84, 54, 9, p.K) + rr(100, 90, 36, 10, 5, p.L) + rr(100, 108, 56, 10, 5, p.M)
            + rr(104, 144, 48, 12, 4, p.L) + rr(62, 156, 132, 42, 15, p.F)
            + circ(98, 177, 7.5, p.K) + circ(128, 177, 7.5, p.K) + circ(158, 177, 7.5, p.K))


def restaurant(p):
    tines = "".join(rr(x, 66, 7, 36, 3.5, p.F) for x in (54, 65, 76))
    return (tines + rr(54, 96, 29, 14, 7, p.F) + rr(62, 104, 13, 92, 6.5, p.F)
            + rr(178, 66, 16, 130, 8, p.F) + path("M178 70C160 80 156 108 164 128H178Z", p.F)
            + circ(124, 130, 46, p.F) + circ(124, 130, 28, p.L))


def retail(p):
    return (line("M104 100V86A24 24 0 0 1 152 86V100", p.L, 13)
            + path("M76 100H180L190 186Q191 198 178 198H78Q65 198 66 186Z", p.F, 6) + circ(128, 148, 15, p.L) + circ(128, 148, 6, p.K))


def pharmacy(p):
    cap = (path("M96 98H128V158H96A30 30 0 0 1 96 98Z", p.F, 0) + path("M128 98H160A30 30 0 0 1 160 158H128Z", p.L, 0))
    return (f'<g transform="rotate(-45 128 134)">{cap}</g>' + rr(176, 58, 14, 46, 7, p.F) + rr(160, 74, 46, 14, 7, p.F))


def chain(p):
    return (line("M128 106L88 150M128 106L168 150M104 176H152", p.L, 15)
            + circ(128, 80, 28, p.F, f'stroke="{p.K}" stroke-width="7"')
            + circ(80, 178, 28, p.M, f'stroke="{p.K}" stroke-width="7"')
            + circ(176, 178, 28, p.M, f'stroke="{p.K}" stroke-width="7"'))


def interior(p):
    return (rr(80, 80, 96, 66, 26, p.F) + rr(66, 130, 124, 46, 17, p.M, f'stroke="{p.K}" stroke-width="6"')
            + rr(52, 104, 40, 76, 19, p.F, f'stroke="{p.K}" stroke-width="6"') + rr(164, 104, 40, 76, 19, p.F, f'stroke="{p.K}" stroke-width="6"')
            + rr(78, 180, 12, 18, 5, p.F) + rr(166, 180, 12, 18, 5, p.F))


def approvals(p):
    shield = "M128 58L192 84V132C192 166 164 188 128 202C92 188 64 166 64 132V84Z"
    return path(shield, p.F, 8) + line("M98 130L121 153L160 106", p.K, 17)


def notes(p):
    return (path("M80 60H150L184 94V198H80Z", p.F, 8) + poly([(150, 60), (184, 94), (150, 94)], p.L, 6)
            + rr(98, 124, 68, 11, 5.5, p.K) + rr(98, 148, 68, 11, 5.5, p.K) + rr(98, 172, 42, 11, 5.5, p.K))


def crm(p):
    funnel = [(58, 70), (198, 70), (148, 130), (148, 190), (108, 168), (108, 130)]
    return poly(funnel, p.F, 10) + rr(70, 52, 116, 14, 7, p.L) + circ(128, 100, 9, p.K)


def appointments(p):
    return (rr(62, 70, 132, 126, 18, p.F) + rr(62, 70, 132, 32, 18, p.L) + rr(86, 52, 14, 34, 7, p.F) + rr(158, 52, 14, 34, 7, p.F)
            + rr(82, 118, 26, 22, 5, p.K) + rr(116, 118, 26, 22, 5, p.L) + rr(150, 118, 26, 22, 5, p.L) + rr(82, 150, 26, 22, 5, p.L) + rr(116, 150, 26, 22, 5, p.L))


def discuss(p):
    return (rr(58, 62, 140, 92, 22, p.F) + poly([(88, 150), (88, 190), (126, 150)], p.F, 6) + rr(80, 90, 96, 11, 5.5, p.K) + rr(80, 114, 62, 11, 5.5, p.L)
            + rr(150, 130, 60, 56, 18, p.L) + poly([(190, 180), (190, 208), (170, 184)], p.L, 6))


def mail(p):
    return (rr(58, 78, 140, 100, 16, p.F) + poly([(66, 92), (128, 140), (190, 92)], p.K, 4, None, 0) + line("M66 92L128 140L190 92", p.K, 9)
            + rr(150, 150, 62, 44, 14, p.L) + line("M164 172L178 184L200 160", p.F, 8))


def shop(p):
    return (poly([(62, 92), (194, 92), (184, 196), (72, 196)], p.F, 10) + line("M100 92C100 64 112 52 128 52C144 52 156 64 156 92", p.L, 9)
            + circ(106, 124, 8, p.K) + circ(150, 124, 8, p.K))


def todo(p):
    return (rr(66, 56, 124, 144, 18, p.F) + line("M88 100L102 114L128 84", p.K, 12) + rr(138, 94, 36, 11, 5.5, p.L)
            + line("M88 150L102 164L128 134", p.K, 12) + rr(138, 144, 36, 11, 5.5, p.L))


def dashboards(p):
    return (rr(62, 62, 132, 132, 18, p.F) + rr(80, 142, 22, 34, 5, p.L) + rr(117, 114, 22, 62, 5, p.K) + rr(154, 92, 22, 84, 5, p.L)
            + rr(80, 80, 96, 9, 4.5, p.M))


def projects(p):
    return (rr(66, 62, 124, 138, 16, p.F) + rr(104, 50, 48, 26, 10, p.L)
            + line("M88 118L100 130L122 104", p.K, 12) + rr(130, 112, 40, 11, 5.5, p.K)
            + line("M88 160L100 172L122 146", p.K, 12) + rr(130, 154, 40, 11, 5.5, p.K))


def people(p):
    return (circ(128, 92, 26, p.F) + path("M78 184C80 148 102 132 128 132C154 132 176 148 178 184Z", p.F, 8)
            + circ(190, 108, 15, p.L) + path("M168 178C170 156 180 146 192 146C206 146 216 156 218 178Z", p.L, 6)
            + circ(66, 108, 15, p.L) + path("M38 178C40 156 50 146 64 146C76 146 86 156 88 178Z", p.L, 6))


def expenses(p):
    return (poly([(70, 60), (186, 60), (186, 200), (162, 184), (138, 200), (116, 184), (92, 200), (70, 184)], p.F, 8)
            + rr(92, 92, 72, 11, 5.5, p.K) + rr(92, 118, 72, 11, 5.5, p.K) + rr(92, 144, 44, 11, 5.5, p.K) + circ(176, 176, 22, p.L) + rr(166, 172, 20, 8, 4, p.K))


def helpdesk(p):
    return (path("M72 96C72 74 90 60 128 60C166 60 184 74 184 96L184 128C184 150 166 164 128 164L108 164L84 188L88 160C76 154 72 142 72 128Z", p.F, 8)
            + circ(104, 112, 9, p.K) + circ(128, 112, 9, p.K) + circ(152, 112, 9, p.K))


def manufacturing(p):
    return (rr(58, 120, 140, 70, 10, p.F) + poly([(58, 120), (92, 84), (92, 120)], p.F, 6) + poly([(98, 120), (132, 84), (132, 120)], p.F, 6)
            + rr(160, 66, 26, 74, 8, p.L) + rr(72, 148, 20, 24, 4, p.K) + rr(104, 148, 20, 24, 4, p.K) + rr(136, 148, 20, 24, 4, p.K))


def subscriptions(p):
    return (line("M76 112C76 86 98 66 126 66C142 66 156 72 166 82", p.F, 14) + poly([(176, 56), (180, 96), (142, 90)], p.F, 4)
            + line("M180 144C180 170 158 190 130 190C114 190 100 184 90 174", p.F, 14) + poly([(80, 200), (76, 160), (114, 166)], p.F, 4)
            + circ(128, 128, 14, p.L))


def recruitment(p):
    return (circ(112, 90, 26, p.F) + path("M62 182C64 146 86 130 112 130C138 130 160 146 162 182Z", p.F, 8)
            + circ(176, 150, 28, p.L) + line("M164 150L173 159L190 140", p.K, 9))


def documents(p):
    return (poly([(78, 56), (150, 56), (184, 90), (184, 200), (78, 200)], p.F, 8)
            + poly([(150, 56), (150, 90), (184, 90)], p.L, 4) + rr(98, 118, 66, 10, 5, p.K) + rr(98, 142, 66, 10, 5, p.K) + rr(98, 166, 40, 10, 5, p.K))


def knowledge(p):
    return (rr(64, 70, 60, 120, 8, p.F) + rr(132, 70, 60, 120, 8, p.F) + rr(124, 70, 8, 120, 2, p.K)
            + rr(76, 96, 36, 8, 4, p.K) + rr(76, 116, 36, 8, 4, p.K) + rr(144, 96, 36, 8, 4, p.K) + rr(144, 116, 36, 8, 4, p.K))


def quality(p):
    return (path("M128 52L196 78L196 128C196 162 166 186 128 202C90 186 60 162 60 128L60 78Z", p.F, 8)
            + line("M98 128L120 150L162 104", p.K, 14))


def payroll(p):
    return (rr(60, 88, 136, 92, 12, p.F) + rr(60, 112, 136, 14, 0, p.K) + circ(128, 152, 18, p.L) + rr(76, 66, 104, 14, 7, p.L))


def planning(p):
    return (rr(58, 72, 140, 124, 14, p.F) + rr(58, 72, 140, 28, 0, p.K) + rr(80, 118, 26, 20, 5, p.L) + rr(115, 118, 26, 20, 5, p.L) + rr(150, 118, 26, 20, 5, p.L)
            + rr(80, 150, 26, 20, 5, p.L) + rr(115, 150, 26, 20, 5, p.K))


def calendar(p):
    return (rr(58, 78, 140, 118, 16, p.F) + rr(58, 78, 140, 30, 0, p.K) + rr(86, 58, 14, 36, 7, p.F) + rr(156, 58, 14, 36, 7, p.F)
            + rr(80, 122, 22, 18, 5, p.L) + rr(117, 122, 22, 18, 5, p.L) + circ(168, 131, 15, p.K) + rr(80, 152, 22, 18, 5, p.L) + rr(117, 152, 22, 18, 5, p.L))


def surveys(p):
    return (rr(70, 62, 116, 140, 16, p.F) + rr(104, 50, 48, 26, 8, p.L) + rr(88, 104, 18, 14, 4, p.K) + rr(114, 106, 54, 10, 5, p.L)
            + rr(88, 134, 18, 14, 4, p.K) + rr(114, 136, 54, 10, 5, p.L) + rr(88, 164, 18, 14, 4, p.K) + rr(114, 166, 40, 10, 5, p.L))


def marketing(p):
    return (rr(54, 82, 148, 100, 14, p.F) + poly([(54, 90), (128, 140), (202, 90)], p.K, 4) + rr(54, 82, 148, 12, 0, p.L))


def events(p):
    return (poly([(52, 96), (204, 96), (204, 128), (190, 128), (190, 160), (204, 160), (204, 192), (52, 192), (52, 160), (66, 160), (66, 128), (52, 128)], p.F, 6)
            + rr(150, 110, 8, 72, 4, p.K) + circ(100, 144, 16, p.L))


def maintenance(p):
    return (poly([(70, 176), (150, 96), (170, 116), (90, 196)], p.F, 8) + circ(166, 90, 34, p.F) + circ(176, 80, 16, p.K) + rr(150, 60, 40, 22, 6, p.K)
            + circ(88, 178, 8, p.L))


def sign(p):
    return (rr(66, 56, 108, 144, 14, p.F) + rr(84, 80, 72, 10, 5, p.L) + rr(84, 102, 72, 10, 5, p.L) + rr(84, 124, 44, 10, 5, p.L)
            + poly([(120, 178), (176, 122), (192, 138), (136, 194)], p.K, 6) + poly([(112, 200), (120, 178), (136, 194)], p.K, 4))


def website(p):
    return (circ(128, 128, 70, p.F) + rr(58, 124, 140, 8, 0, p.K) + rr(124, 58, 8, 140, 0, p.K)
            + '<ellipse cx="128" cy="128" rx="30" ry="70" fill="none" stroke="%s" stroke-width="8"/>' % p.K)


# name -> (label, tile colour, glyph builder)
ICONS = {
    "sales": ("Sales", "#d6455d", sales),
    "contacts": ("Contacts", "#5b4bdb", contacts),
    "catalog": ("Products", "#0f8f6f", catalog),
    "inventory": ("Inventory", "#c9731a", inventory),
    "purchase": ("Purchasing", "#1f5bb8", purchase),
    "billing": ("Invoicing", "#7a4fd0", billing),
    "accounting": ("Accounting", "#0e7a8a", accounting),
    "imports": ("Imports", "#2b6cb0", imports),
    "coldstorage": ("Cold storage", "#3a8fd8", coldstorage),
    "fleet": ("Fleet", "#b45309", fleet),
    "assets": ("Assets", "#6b6b2a", assets),
    "coldchain": ("Cold chain reports", "#1b1740", coldchain),
    "apps": ("Apps", "#5e5a75", apps),
    "settings": ("Settings", "#5e5a75", settings),
    "pos": ("Point of sale", "#2f9e44", pos),
    "restaurant": ("Restaurant", "#e8590c", restaurant),
    "retail": ("Retail", "#d9480f", retail),
    "pharmacy": ("Pharmacy", "#0ca678", pharmacy),
    "chain": ("Chain", "#364fc7", chain),
    "interior": ("Interior projects", "#a0522d", interior),
    "approvals": ("Approvals", "#2b8a3e", approvals),
    "notes": ("Notes", "#e0a100", notes),
    "crm": ("CRM", "#8a3ffc", crm),
    "projects": ("Projects", "#0d9488", projects),
    "people": ("People", "#c2410c", people),
    "expenses": ("Expenses", "#b7791f", expenses),
    "helpdesk": ("Helpdesk", "#0369a1", helpdesk),
    "manufacturing": ("Manufacturing", "#4d7c0f", manufacturing),
    "subscriptions": ("Subscriptions", "#7c3aed", subscriptions),
    "recruitment": ("Recruitment", "#be185d", recruitment),
    "documents": ("Documents", "#475569", documents),
    "knowledge": ("Knowledge", "#0f766e", knowledge),
    "quality": ("Quality", "#15803d", quality),
    "payroll": ("Payroll", "#9a3412", payroll),
    "planning": ("Planning", "#4338ca", planning),
    "calendar": ("Calendar", "#a21caf", calendar),
    "surveys": ("Surveys", "#0891b2", surveys),
    "marketing": ("Email Marketing", "#db2777", marketing),
    "events": ("Events", "#ea580c", events),
    "maintenance": ("Maintenance", "#475569", maintenance),
    "sign": ("Sign", "#4f46e5", sign),
    "website": ("Website", "#0d9488", website),
    "dashboards": ("Dashboards", "#6d28d9", dashboards),
    "appointments": ("Appointments", "#0e7490", appointments),
    "todo": ("To-do", "#16a34a", todo),
    "discuss": ("Discuss", "#714b67", discuss),
    "mail": ("Inbound mail", "#0f766e", mail),
    "shop": ("Online shop", "#be123c", shop),
}


def glyph_of(colour, builder):
    # stroke="none" up front: the app wraps glyphs in a group that strokes white, and these are solid shapes.
    return f'<g stroke="none">{builder(P(colour))}</g>'


def tile(label, colour, builder):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-labelledby="t">'
            f'<title id="t">{label} icon</title><rect width="256" height="256" rx="58" fill="{colour}"/>{glyph_of(colour, builder)}</svg>\n')


def main():
    out = ROOT / "public/brand/apps"
    out.mkdir(parents=True, exist_ok=True)
    ts = ["// Generated by brand/build-app-icons.py. Do not edit by hand.", "export const APP_GLYPHS: Record<string, { label: string; color: string; svg: string }> = {"]
    for name, (label, colour, builder) in ICONS.items():
        (out / f"{name}.svg").write_text(tile(label, colour, builder))
        ts.append(f"  {json.dumps(name)}: {{ label: {json.dumps(label)}, color: {json.dumps(colour)}, svg: {json.dumps(glyph_of(colour, builder))} }},")
    ts.append("};\n")
    (ROOT / "src/app/ui/app-glyphs.ts").write_text("\n".join(ts))
    print("wrote", len(ICONS), "icons")


main()
