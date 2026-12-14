# How a complete business system looks and behaves

Measured and observed in the public ERP demo (list, form, kanban and dashboard screens in several apps, plus computed sizes read from the page), 2026-10-16. This is a description of **patterns and proportions**, not of any product's artwork. Meloo keeps its own identity (fonts, colours, icon family, wordmark; see `brand/BRAND.md`). The goal is the same *quality of workflow*: dense, calm, predictable screens that a clerk can use all day.

## 1. Principles seen across every app

1. **One shell, always the same.** A slim top bar (46 px) holds the app switcher, the current app's name, that app's section menu, then on the right: notifications, activities, company and the user. The page below never changes layout between apps.
2. **One control panel on every screen.** 61 px tall, 16 px side padding: breadcrumb and title on the left with a "New" button, the **search box in the middle**, the pager and **view switcher on the right**.
3. **Data first, chrome second.** Lists are 40 px rows at 14 px type, with a thin 1 px separator and no zebra stripes. Headers are muted grey, not bold.
4. **Colour carries state, not decoration.** Neutral surfaces; one brand colour for the primary action; green, orange, red, blue for status pills and clocks.
5. **Everything is a link.** Any number on a dashboard, banner or stat button opens the matching filtered list.
6. **Same record, many views.** The same data opens as list, kanban, calendar, pivot, graph, map, Gantt or activity matrix, switched from the control panel without losing filters.
7. **The record page is a workspace.** Actions on the left, the stage track on the right, related-record counters across the top, the form in the middle, the conversation on the side.
8. **Empty states teach.** A new journal card or app shows a one-line explanation and a "Set up" button with a small illustration instead of a blank grid.

## 2. Measurements (from the running demo, dark and light share them)

| Thing | Value |
|---|---|
| Base font | system UI stack, 14 px, regular; titles 20-24 px; KPI numbers 20 px semibold; badges 10 px |
| Top bar | 46 px high |
| Control panel | 61 px, padding 8 16 16 |
| List row | 40 px; header 39 px, padding 8 4 8 16 |
| Button | 33 px high, padding 5 10, radius 6 px, one filled primary per screen area |
| Search box | 37 px, fully rounded, with a facet chip (for example `Favorites ×`) before the text |
| Badge (count) | 9.8 px text, radius pill |
| Status pill | rounded rectangle, tinted background of the status colour, 12-13 px text |
| Surface colours (dark) | page `#1f1f23`, card/search `#2c2e35`, line `#3e3f47`, text `#ebebeb`, muted `#b3b4b8` |
| Brand (example) | `#92427d` for primary buttons, teal for links on dashboards |

Meloo already has the equivalent tokens in `brand/tokens.css`; map these roles onto them: page, surface, line, text, muted, primary, link, and the four status tints.

## 3. The control panel

- **Breadcrumb and title.** `Sales / Quotations`. Clicking a crumb goes back one level with filters kept. A three-dot gear menu next to the title holds import, export, saved views, "Add to dashboard".
- **Search.** Click shows a dropdown in three columns: **Filters** (checkboxes, with date-period sub-menus such as Order date: month, quarter, year), **Group by** (with custom grouping), **Favorites** (saved searches, shareable, with a "default" flag). Typing offers "Search *Customer* for: abc" lines; Enter adds a chip. Chips can be removed one by one; the active default filter shows as a chip.
- **Pager.** `1-31 / 31` with previous and next arrows. On a form it pages through the records of the list you came from.
- **View switcher.** Icons for the available views; the current one is filled.
- **Action buttons.** "New" (primary), optional "Upload" or "Import". On a list with selected rows a bar appears: *N selected*, Select all, Actions menu (export, archive, delete, duplicate, mass edit), Print menu.

## 4. List view

- Columns can be shown or hidden from the right-most settings icon; width is draggable; sort by clicking a header.
- **Inline cells by type**: monetary right-aligned, status as a coloured pill, tags as small chips, assignee as a round avatar, priority as stars, activity as a coloured clock with the next due text, many-to-one as a link on hover.
- **Optional editable lists**: click a cell to edit in place, Tab moves to the next cell, a new line is added from the last row.
- **Grouping** shows a collapsible header row with count and sums of numeric columns; groups can be nested.
- **Footer** shows column totals of the selected or visible rows.
- **Banner above the list.** Optional strip of clickable tiles and a KPI box. Example (Quotations): tiles *2 To confirm*, *35 To deliver*, *29 To invoice*, then a date-range dropdown (*Last 7 days*) with *Sales orders 40 (+300%)* and *Sales revenue $466,745 (+3220%)* showing change against the previous period in green or red.
- **Row decoration**: late items in red text, done in muted, warnings with an icon.

## 5. Form view

Layout, top to bottom:

1. **Control panel**: `New | Quotations / S00068 ⋮` and on the right the pager and an attach-to-list indicator.
2. **Action bar**: the primary next step is filled (*Create invoice*), then secondary buttons (*Send*, *Preview*, *Cancel*). Which buttons appear depends on the stage.
3. **Status bar** on the right of the action bar: a segmented track (*Quotation | Quotation sent | Sales order*) with the current stage highlighted. Clicking a stage moves the record where allowed.
4. **Stat buttons** row (top right of the sheet): icon, count and label (*1 Projects / 1 Tasks*, *Recorded 0 Hours*, *Invoices 2*, *Delivery 1*). They show only when the count applies.
5. **Sheet**: big record number or name as the title; then two columns of label/value pairs. Labels are muted and right-aligned to the field; required ones are bold; a small `?` shows help on hover. Related fields stack (an address block under the customer). Many-to-one fields show a link icon to open the target and an inline "Create" in the dropdown.
6. **Tabs** under the header fields (*Order lines | Quote builder | Other info | Notes*). The first tab holds the line grid.
7. **Line grid**: drag handle, editable cells, tax chips, discount column, line total, an options menu to show or hide columns, and under it **Add a line**, **Add a section**, **Add a note** and **Catalogue**. Product cell autocompletes by name or code and fills description, unit, price and taxes.
8. **Totals block** bottom right: untaxed, per-tax lines, total; a Tax excl./incl. toggle; extra rows (Discount, Down payment, Amount due, paid and outstanding credits).
9. **Terms** line under the grid with a link to the conditions page.

Form behaviours: autosave on leaving the field or the page; unsaved indicator with Save / Discard; read-only look after the document is locked (posted invoice, done transfer); required-field highlight; computed values update live; warning banners (duplicate reference, credit limit) above the sheet; keyboard: Alt+S save, Alt+J new line.

## 6. The conversation panel (chatter)

Right side on wide screens, below the form on narrow ones. Top buttons: **Send message** (primary), **Log note**, **Activity**; small icons for search, attachments (count) and followers (count). The timeline below, newest first, groups by day with a centred date label. Entries: a user avatar, name, time, text; field changes shown as `old → new`; attachments as thumbnails; scheduled activities shown on top as a card list with *Done*, *Edit*, *Cancel*; automated system entries (*Sales Order created*) in muted style. Email replies from customers land here too, and mentions (`@name`) notify.

## 7. Kanban view

- Columns per stage with the stage name, record count and a sum (expected revenue, hours); a coloured progress bar under the header splits by activity state; a "+" quick-create at the top; fold and unfold; drag cards across columns and reorder.
- Card anatomy: title (bold), sub-line (customer), value, tags, priority stars, due clock, assignee avatar bottom right, a three-dot menu (edit, delete, colour). Cards for stock items show an image on the left.
- Empty column shows a faint "drop here" area; a ribbon marks *Won* or *Archived*.
- Column menus: fold, edit stage, delete, set as default.

## 8. Dashboards (app home)

- **KPI strip** across the top: 4-5 tiles (*Invoices*, *Expenses*, *Cash*, *Receivable*, *Payable*), muted label above a large figure; a dashed tile prompts setup tasks.
- **Cards grid**, three across on wide screens. One card per journal / team / operation. Anatomy: coloured left edge for the focus card; title in the link colour; primary button (*New*, *Upload*, *Transactions*); two to four small lines (count and amount, each a link); a mini chart at the bottom (bars per month for sales and purchases, an area line for bank balance).
- **Operations cards** (Inventory) show the big action (*40 To deliver*) and tiny bars per day with late and waiting counts.
- Cards can be dragged to reorder per user; archived journals vanish.
- Dashboards respond to a search box (favourites filter) and pager when there are many.

## 9. Reports

- Financial reports render as a tree table: collapsible lines, columns for periods, a comparison selector, a filter bar (date range with quick picks, journals, analytic, multi-company), a **Print / Export** menu, and every number is a link to the underlying entries.
- Analysis screens (pivot, graph) have a measures dropdown, a rows/columns header you can expand by clicking, flip axes, download as spreadsheet, insert into a dashboard.
- Graphs: bar, line, pie, stacked, cumulative toggle; descending/ascending order.

## 10. Settings screens

A left rail of app names, a search that filters the settings, and for the chosen app a two-column grid of **setting blocks**. Each block has a toggle or field, a bold title, a muted one-line help, and sometimes a link to a deeper screen ("Configure taxes"). Toggling a feature that needs another module offers to install it. A **Save** button appears at the top once something changed.

## 11. Wizards and dialogs

Modal dialog with a title, a short form, primary action on the left of the footer and Cancel/Discard on the right. Examples: *Register payment* (journal, method, amount, date, memo, group), *Create invoice* (regular / down payment percent / fixed), *Reverse entry*, *Lock dates*, *Backorder confirmation*, *Lost reason*, *Send message* (template, recipients, attachments, schedule).

## 12. Small details worth copying

- Skeleton rows while loading, never a blank page.
- A toast in the top right after each action (*Invoice posted*), with undo where possible.
- Breadcrumb keeps the path; browser back works; URLs are stable and shareable (`/sales/68`).
- Archive instead of delete; deleted items go to a trash with restore for documents.
- Number formats follow the language; a company currency symbol before the figure; negative in red.
- Avatars and company logos in lists make scanning faster than text alone.
- Hotkeys shown in tooltips (`Alt` overlay).
- Print layouts are templated (header, footer, colour, logo) per company and document type.
- Responsive: below 768 px the top bar collapses to an app drawer, lists become cards, the chatter goes under the form, kanban becomes one column at a time.

## 13. The shared kit (built) and what is still to build

The eight components exist in `src/app/ui/kit/` and **Sales** (list and record) is the first app converted. A new app follows the same recipe; see "How to use it" below.

| Pattern | Component | Status |
|---|---|---|
| Control panel: breadcrumb, title, actions, search, pager, views | `ControlPanel` | Done |
| Search schema: one declaration gives the search box, filter menu, group-by menu and the typed URL | `SearchSpec`, `parseSearch`, `searchHref`, `SearchBar` | Done (filters OR within a group; text search; group by; no saved favourites yet) |
| View switcher | `ViewSwitcher` (list, board, graph) | Done. Board has no drag between stages yet; pivot, calendar and map are not built |
| Status bar | `StatusBar` in `page-header.tsx` (steps may carry a link) | Done as display; stage buttons are still the action buttons |
| Stat buttons | `StatButtons` | Done |
| Line grid with sections and notes, running totals | `LineGrid` | Done for sales quotes (`sales_line_label`); invoices, purchase and others still use `LinesEditor` |
| Conversation panel: notes, planned activities, changes | `Chatter` (tables `record_note`, `record_activity`; service `src/platform/records/chatter.ts`) | Done. Notes are permanent. No emails or followers yet |
| Ticking rows: "N selected ×" replaces the search, bulk buttons, Export to CSV, ticked rows tinted | `Selectable`, `AllCheck`, `RowCheck` (`kit/list-selection.tsx`); server side `runBulk` (`ui/bulk.ts`) | Done on quotes (Confirm) and invoices (Post). Each row goes through the single-record service, so permissions and checks are the same; a failure does not stop the others |
| Dashboard cards, KPI strip, list banner, mini bars | `DashboardCard`, `KpiStrip`, `ListBanner`, `MiniBars` | Done; used by the Sales list banner. App home dashboards still to build |

Still to build from this guide: saved favourites, pivot and calendar views, drag between board columns, "my activities" list and the badge in the top bar, settings blocks per app, toasts and undo, followers and sent emails in the conversation, the company switcher.

### How to use it

1. Declare the search: `const spec: SearchSpec = { filters: [...], groupBy: [...], views: ["list", "kanban", "graph"] }` and read the address with `parseSearch(spec, await searchParams)`.
2. Put the service's filters in the service (SQL, scoped by `scopedWhere`); return rows, totals and, for grouping and graphs, sums computed in the database.
3. Render `<ControlPanel crumbs actions search pager views />`, then `<ListBanner />` if the app has "what to do next" counts, then the view for `state.view`.
4. For a record: `<ControlPanel crumbs>` with the buttons and `<StatusBar>` as children, `<StatButtons />`, the form (use `<LineGrid />` for lines), and `<Chatter />` on the right inside `<div className="rec">`.
5. To let people tick rows: wrap the table in `<Selectable ids={rows.map(r => r.id)} actions={[{ label, run }]}>`, put `<AllCheck />` first in the header and `<RowCheck id />` first in each row (give the `<tr>` a `data-id`), and write the action as `runBulk(ids, id => service(session, id))` in the app's `actions.ts`.
6. Put the new texts into `src/i18n/bn/kit.ts` (or the app's own file).

## 14. The visual layer (measured again 2026-12-13, light theme)

Re-measured in the public demo after its latest release. The patterns above still hold; these are the exact proportions, and how each maps onto Meloo's own tokens. In the signed-in app the colours and type follow the reference too; icons and the wordmark stay Meloo's. The rules live in `src/app/workspace.css`, loaded after `globals.css`, so the look can be changed in one place.

| Thing | Measured | Meloo |
|---|---|---|
| Page | `#f8f9fa`, text `#212529`, 14 px system font | `--bg`, `--text`, 14 px system font (workspace default) |
| Top bar | 46 px, **no fill of its own**: it sits on the page colour; app name 16.8 px; sections are 26 px text buttons, radius 6, padding 0 8 | `--bg`, the same sizes |
| Control panel | padding 8 16 16; row 37 px; New 33 px filled; secondary buttons white with `#ced4da` border | same, `--primary-solid`, `--border-strong` |
| Buttons | 33 px, padding 5 10, radius 6, weight 500 | `.btn` |
| Search | 37 px, pill on the left, white; facet chip 23 px radius 6 on the page colour, its icon in a tinted square | `.sbar-field`, `.chip` |
| Menus | radius 12, 1 px `#dee2e6`, shadow `0 8px 16px rgb(0 0 0 / .15)`; items 27 px, radius 8, padding 3 20, weight 500 | `--shadow-2`, `--radius-menu` |
| Search menu | three columns (Filters, Group by, Favourites), 15.4 px headings with an icon, separators between groups | `.sbar-menu` |
| List | full width, **no outer border or radius**, white; header 39 px, normal case, muted, weight 400; rows 41 px, padding 8 5 8 16, 1 px line under each row; selected row tint `#d1ecf1`; footer sums weight 500 | `table.data` inside `.scroll` |
| Selection | ticking rows swaps the search for "*N* selected ×" and the bulk actions; footer sums only the selected rows | `ListSelection` (still to build) |
| Board | columns 348 px with no background, padding 0 16 16; title 16.8 px weight 500; a 13 px progress bar under it; sum on the right; cards white, 1 px border, radius 8, padding 8, 13 px text | `.kanban`, `.kcol`, `.kcard` |
| Form | status row 41 px: buttons on the left, the stage track on the right (one white segmented control, radius 8, current stage tinted); sheet white, 1 px border, radius 8, padding 24; title 33.6 px weight 500; labels weight 500; field values 14 px; tabs underlined in the primary colour | `.rsheet`, `.sheet-title`, `.fgrid`, `.statusbar` |
| Conversation | a column beside the sheet (530 px at 1440 wide) on the page colour, buttons in one row at the top (Send message filled, Log note, Activity), day separators centred | `.rec`, `.chatter` |
| Dialog | 620 px wide, radius 8, header 18.2 px weight 500, footer buttons primary first, on the left | `.dlg` |
| Badges / tags | pill, 12 px weight 500, tinted fill with a darker 1 px edge | `.badge` |
| Numbers | thousands separators, currency symbol before the figure, tabular figures | `groupDigits()` in `src/app/ui/format.ts` |

Colour and type follow the reference in the signed-in app: neutral greys, system type, one solid accent for filled buttons and one action colour for links and selection (`--ws-solid`, `--ws-action` in `workspace.css`; change the pair there). Both themes are measured (dark on 2026-12-13: page `#1f1f23`, cards `#2c2e35`, borders `#3e3f47`, text `#ebebeb`, filled buttons `#92427d`); in dark, links stay lighter than the reference's `#398a88` so they keep 4.5:1, and warn and bad are ours. Meloo's indigo and Satoshi stay on the front page and as a choice under Settings > Appearance. Meloo's app icons and wordmark stay. Never copied: the reference's name, logo, icon artwork, illustrations, CSS or code.
