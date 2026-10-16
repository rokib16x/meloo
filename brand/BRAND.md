# Meloo brand kit (v0.1, draft)

## Name
**Meloo** (pronounced *meh-LOO*). Short, easy to say and type in English and Bangla, friendly rather than corporate.
It sits close to the Bangla word *mela* (মেলা, a fair or gathering), which fits a system where every part of a
business comes together. That link is a nice story, not a claim of origin.

Name checks done so far: two web searches found no ERP, POS or software company called "Meloo".
This is **not** a trademark or domain clearance. Before launch: check domains (`meloo.com`, `.app`, `.io`, `.com.bd`),
trademark databases (Bangladesh DPDT and WIPO), and GitHub/npm names.

Alternates if Meloo does not clear: **Hishab** (হিসাব, "accounts/reckoning"), **Dokan** (দোকান, "shop").
Neither has been checked for availability.

## Idea behind the logo
Three rounded bars, staggered like lines in a ledger or modules stacked on one system: each is its own thing, together they make one
mark. Indigo, melon and ink are the three brand colours. The mark deliberately avoids overlapping circles (too close to existing
payment-card marks).

- Symbol: indigo, melon and ink pills (18 high, fully rounded), offset left and right on a 100-unit square.
- Wordmark: lower-case, rounded monoline letters drawn from circles and straight stems, all in ink; the two "o" rings are spaced
  so they do not touch or overlap.
- All letters are drawn as paths, so the logo needs no font file.

## Logo files (`brand/logo/`)
| File | Use |
|---|---|
| `meloo-lockup.svg` | Default: symbol + wordmark on light backgrounds |
| `meloo-lockup-white.svg` | On ink, indigo or dark UI |
| `meloo-lockup-mono.svg` | One colour via `currentColor` (receipts, stamps, fax-quality print) |
| `meloo-wordmark.svg` | When the symbol sits elsewhere |
| `meloo-symbol.svg` | Favicon, avatar, small spaces |
| `meloo-app-icon.svg` | App and PWA icon (rounded tile) |

Rules: keep clear space equal to the height of the "o" around the logo; minimum width 96 px for the lockup,
16 px for the symbol; never stretch, recolour outside this palette, add shadows or put it on busy photos.
Receipt printers: use the mono lockup as a 1-bit bitmap, no gradients.

## Colour (`tokens.css`)
| Name | Hex | Use | Contrast |
|---|---|---|---|
| Indigo | `#5B4BDB` | Primary buttons, links, active states | 6.0:1 on white |
| Melon | `#FF6B57` | Accent, highlights, illustration. **Text on melon is always ink** | ink on melon 6.0:1 |
| Ink | `#1B1740` | Text, dark surfaces, logo lens | 15.8:1 on paper |
| Paper | `#F8F7FB` | App background | |
| Muted | `#5E5A75` | Secondary text | 6.2:1 on paper |
| Status | ok `#11704C`, warn `#8F5400`, bad `#B32D23`, info `#1F5BB8` | Badges, alerts on tinted backgrounds | all ≥ 5.3:1 |

Melon on white is only 2.8:1: use it for shapes, never for body text.
Dark theme tokens are in `tokens.css` (indigo lifts to `#8F83FF`, melon to `#FF7F6D`).
Status is never colour alone: always pair it with a word or icon.

## Typography
- **Plus Jakarta Sans**: headings 800, body 400, labels 600.
- **Hind Siliguri**: Bangla text (fallback in the font stack).
- **JetBrains Mono**: codes, lot numbers, invoice numbers.
- Numbers in tables use tabular figures (`.num` class) so columns align.

## Voice
Plain, warm, exact. Short sentences. Say what happened and what to do next.
- Say: "Switch on Pharmacy" · "3 lots expire this week" · "This will hide Pharmacy. Your data stays."
- Avoid: jargon ("provision", "instantiate"), blame ("you failed to…"), hype ("revolutionary").
- Money and stock are always exact: never round in copy.
- Taglines (pick one): **Everything connects.** · *Run your whole business on one simple system.* · *Switch on what you need.*

## Shape and feel
Rounded (12px controls, 20px cards), generous spacing, calm paper background, one clear action per screen.
Dense tables are fine for back-office work, but with 12–16px cell padding and tabular numbers.

## Open decisions
1. Confirm the name after domain and trademark checks.
2. Review the logo at small sizes in print and on a real receipt printer.
3. Licence and product name for docs (currently Meloo).

Open `brand/preview.html` through any static server to see the full sheet:
```bash
cd brand && python3 -m http.server 8765
```


## App icons

One system for every app, built with the logo-design skill's rules: a squircle tile in the app's own flat colour, a **solid** glyph (no hairlines) with one idea, and three tones taken from the tile (white, a light tint, a mid tint) plus the tile colour itself for cut-outs and for the thin gaps that separate overlapping shapes, in the same spirit as the Meloo mark's three bars. No gradients, filters or text. Rebuild with `python3 brand/build-app-icons.py`. The wordmark strokes are 15 on a 100-unit height (they were 11 and looked thin).


## Screens

The interface follows the conventions of office systems such as ERP and SAP rather than a consumer app: a solid top bar with the app's sections as tabs and a search/jump box (Ctrl or Cmd + K); a bordered control bar above each list; dense lists with a sticky look, small type and tabular numbers; label-above forms that use two columns when there is room; a status pipeline on documents; and an Activity trail (who did what, when) under every record. Small radii (4 to 8 px), one-pixel borders, almost no shadow; colour is for meaning. Light and dark themes both exist; the user menu offers Auto, Light and Dark.


## The public front page (and the choices behind it)

Research (2026 B2B design write-ups and "AI slop" audits) agreed on two things. What is losing: indigo or purple gradients, glows and glass, the centred hero with a pill badge and two buttons, three identical rounded cards, eyebrow labels, numbered markers on content that is not a sequence, arrows on every link, invented statistics, and slogans built on "Not X. Y.". What is working: leading with the real product (real screens, real data), typography doing the structural work, a restrained palette with colour kept for meaning, a little deliberate imperfection, and one purposeful moment of motion instead of fades on everything.

So the page is drawn from the product's own world: paper vouchers on a desk. The hero shows a cash memo, the stock movement and the journal entry it creates, with real account codes and arithmetic that adds up, and a rubber stamp that lands once. Ink, paper, a pale desk and one accent (stamp red). Headings in Familjen Grotesk, body in Satoshi, figures in JetBrains Mono. The app list is a ledger-style index with dotted leaders, the business types are written out in full sentences, and the closing section lists specific things the system does (exact money, reversals instead of edits, database-level separation of companies, an offline till) rather than adjectives. Nothing on it is a statistic we cannot back.
