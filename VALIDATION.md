# Damage Atlas V1.6 — validation

## Dataset and diagram

- 56 included civilization trees; Spartans and Thracians excluded.
- 248 tree-referenced DAT IDs before duplicate consolidation.
- 236 individual records after 12 exact duplicate groups were merged.
- 121 visible evolution lines, including 92 multi-form lines.
- 115 additional forms grouped into existing evolution-line segments.
- 0 buildings in the unit-versus-unit network.
- 1,745 positive directed line-level ribbons in the full network.
- Fire Lancer / Elite Fire Lancer and Mounted Crossbowman / Heavy Mounted Crossbowman are confirmed as single evolution lines through `RegionalUnit` links.

## Automated checks run

- JavaScript tests: **20 passed**.
- Python tests: **9 passed**.
- JSX / JS syntax transpile check: completed after the final source changes.
- Full-graph geometry: all 121 ring arcs have equal angular spans and all 1,745 positive directed ribbons are retained.
- Focused graph geometry: only outgoing edges from and incoming edges to the exact searched DAT form are present; no neighbour-to-neighbour ribbons are generated.
- Form-specific relationship previews: the relationship lists include only lines with positive bonus damage against/from the exact selected form, and display each neighbouring form independently.
- Form comparison: every attacker form is compared with every defender form. Long lines (Militia, Eagle, Champi) retain all rows and columns in a horizontally scrollable matrix.
- Damage spot check: Halberdier (359) → War Elephant (239) calculates to 65; reverse direction calculates to 12.
- Roster assertions: campaign/scenario-only records and the two excluded civilizations are filtered; exact duplicate IDs remain traceable.

## Build / rendering status

A Vite production build and interactive browser render could not be run in this environment because app dependencies were not installed and package registry access was unavailable. The local JavaScript/Python test suites and source syntax checks pass, but the ZIP should still be run locally with `npm install`, `npm test`, `npm run dev`, and `npm run build` before public deployment.
