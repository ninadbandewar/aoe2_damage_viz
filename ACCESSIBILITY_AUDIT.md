# Damage Atlas V1.6 — accessibility audit

## Scope of this pass

This is a **source-level accessibility review**, not a claim of full WCAG 2.2 conformance. The application could not be installed and rendered in a browser in this environment, so screen-reader output, actual browser focus behaviour, zoom reflow, mobile assistive technology, and rendered contrast still need manual verification.

The UI uses an Uber Base-inspired approach: a restrained neutral foundation, semantic type hierarchy, consistent spacing, visible component states, and legibility-first controls. It does not use Uber's proprietary fonts or import its component library. Uber Base guidance: https://base.uber.com/.

## Findings and changes in this pass

| Area | Finding / change | Status |
|---|---|---|
| Text contrast | Primary and secondary interface text uses dark neutral colours on white/light surfaces. Representative source colour pairs were calculated below. | Source values checked; browser rendering pending |
| Direct chart labels | All 121 evolution lines have an external text label with a leader line. Each label is clickable and supports keyboard Enter/Space. Labels use larger type than the previous version. | Improved in source; full-resolution/zoom testing pending |
| Segment controls | Every SVG arc has a descriptive accessible name, `tabindex`, `aria-pressed`, and Enter/Space handling. | Improved in source; keyboard browser test pending |
| Ribbons | SVG ribbons are marked decorative to assistive technology. The corresponding labelled segments, searchable unit forms, relationship lists, and matchup tables expose the same relationships in semantic controls. | Improved in source |
| Search | Search has a programmatic name, combobox/listbox roles, active option state, and Arrow Up/Down, Enter, and Escape support. | Improved in source |
| Form selector | The native select is custom-styled but retains keyboard operation and an explicit label. Each individual form remains selectable. | Improved in source |
| Relationship variants | Normal and upgraded forms are separately named and selectable in the preview. The expandable matrix exposes every attacker-form × defender-form combination, with totals and bonus values. | Improved in source |
| Large comparison tables | Comparison tables have captions, column and row headers, keyboard-focusable horizontal scroll regions, and individual labelled cell buttons. | Improved in source |
| Information dialog | The reference-notes dialog has a programmatic dialog name, Escape/backdrop close, initial focus, Tab focus containment, and focus return to the information button. | Improved in source; browser test pending |
| Calculation table | The class table has a caption, scoped column headers, a keyboard-focusable scroll region, and separate columns for class, attack, armour, and contribution. | Improved in source |
| Controls | Search clear, reset, selector, relationship actions, and comparison cells have visible focus styles and usable control dimensions. | Improved in source |
| Motion | `prefers-reduced-motion: reduce` disables transitions and animations. | Improved in source |
| Responsive layout | Analysis panels stack on narrower screens; the chord diagram and comparison tables can scroll horizontally instead of clipping their content. | Improved in source; device testing pending |

## Representative contrast calculations

Ratios were calculated from the CSS hex colours using the WCAG relative-luminance formula. These are source-colour checks, not screenshot sampling.

| Foreground | Background | Contrast |
|---|---|---:|
| `#141414` primary text | `#FFFFFF` | 18.42:1 |
| `#333333` body text | `#F5F5F5` page background | 11.59:1 |
| `#5B5B5B` secondary text | `#FFFFFF` | 6.79:1 |
| `#707070` subtle text | `#FFFFFF` | 4.95:1 |
| `#003B8E` focus indicator | `#FFFFFF` | 10.42:1 |
| `#145C3A` positive value | `#FFFFFF` | 8.01:1 |
| `#A82D2D` negative value | `#FFFFFF` | 6.82:1 |

The `#444444` diagram outline measures at least 5.20:1 against the light pastel fills sampled from the chart palette. Pastels are used for data segmentation, not for text. Dark outlines, direct labels, leader lines, selection strokes, and semantic names mean that users are not expected to distinguish a matchup solely by colour.

## Remaining manual checks before public deployment

1. Run the app in Chrome, Firefox, and Safari at 100%, 200%, and 400% zoom; confirm labels, search options, comparison matrices, and controls do not clip.
2. Complete search, segment selection, and form comparison using only Tab, Shift+Tab, Arrow Up/Down, Enter, Space, and Escape.
3. Inspect the labelled diagram, relationship cards, information dialog, and comparison tables with NVDA + Firefox or NVDA + Chrome.
4. Confirm dialog focus remains contained while open and returns to the information control after dismissal.
5. Test high-contrast / forced-colours mode and Windows contrast themes.
6. Test mobile screen readers and touch use, especially the dense ring, label lanes, and horizontally scrolling comparison tables.
7. Once dependencies are installed, run an automated scanner such as axe-core against the rendered page, then resolve findings manually.

Relevant WCAG 2.2 criteria include 1.4.3 Contrast (Minimum), 2.1.1 Keyboard, 2.4.7 Focus Visible, 2.5.8 Target Size (Minimum), and 4.1.2 Name, Role, Value: https://www.w3.org/TR/WCAG22/.
