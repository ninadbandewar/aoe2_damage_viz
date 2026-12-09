# AoE2 Damage Atlas — V1.6

A static React + D3 explorer for Age of Empires II: Definitive Edition base-DAT attack/armour matchups. It runs entirely in the browser and is intended for GitHub Pages. There is no backend, account system, dataset import, or runtime Python dependency.

## Roster and evolution lines

The bundled roster contains **236 individual DAT forms**, represented by **121 visible evolution-line segments**. The 92 multi-form lines group 115 additional forms into their parent line. The diagram is about unit-versus-unit relationships; buildings are excluded.

- 56 standard civilization technology trees are included. Spartans and Thracians are excluded.
- 12 groups of exact combat-equivalent DAT copies are merged; original DAT IDs remain traceable.
- Campaign, scenario, helper, building, and other records not referenced by the included civilization trees are omitted.
- Unit evolution links are built from explicit `CivTechTrees` `Link ID` relationships. `Unit`, `UnitUpgrade`, `UniqueUnit`, and `RegionalUnit` link types are supported, including valid links whose child `Node Type` is unspecified.
- Examples include Spearman → Pikeman → Halberdier, Archer → Crossbowman → Arbalester, Fire Lancer → Elite Fire Lancer, and Mounted Crossbowman → Heavy Mounted Crossbowman.

Evolution grouping changes only the diagram representation. Every form keeps its own DAT ID, attack classes, armour classes, HP, and damage calculations.

## Chord diagram

### Full network

- All **121 evolution-line segments** have equal angular size.
- All **1,745 positive directed relationships** remain visible by default. The dense network is intentional.
- A ribbon represents the strongest positive bonus-damage pairing among all form combinations between two evolution lines.
- Source and target ribbon endpoints are normalized separately against the attacker's outgoing and defender's incoming relationships. Ribbon thickness is a relative visual cue, not an absolute damage value.
- Every segment has a direct, clickable label with a leader line. Labels and arcs support pointer selection and keyboard Enter/Space.

### Search and selection

Searching an individual form (including Elite or regional forms) isolates that exact form's incoming and outgoing relationships. It keeps the parent evolution line as one segment and removes all neighbour-to-neighbour ribbons. The same form-specific behaviour is used by the selected-line relationship lists.

Every relationship list shows the selected form's bonus damage against, or from, each available form in the neighbouring line. Expanding **Compare all forms** displays the complete attacker-form × defender-form matrix. The damage breakdown uses attackers as rows and defenders as columns, so a matchup with upgraded forms on both sides shows every combination. Long lines such as Militia, Eagle Warrior, and Champi use a horizontally scrollable matrix rather than squeezing the variants into unreadable badges.

Selecting a cell in a comparison matrix opens that exact matchup and updates the selected evolution form. The form selector is custom-styled to match the interface.

## Damage calculation

For each attack-class row, the calculator looks for an armour entry with the same class ID on the defender. If it exists, that exact armour value is used, including zero or negative values. If it does not exist, the defender's actual DAT `baseArmor` is used.

```text
classContribution = max(min(0, attack), attack - armour)
calculatedDamage = sum(classContribution for every attack class)
finalDamage = max(calculatedDamage, 1)
```

Classes **3 (Base Pierce), 4 (Base Melee), 31 (special melee/base), and 33 (special pierce/base)** are grouped as base/special-base damage. Remaining class contributions form the bonus contribution. Only positive net bonus damage creates a ribbon.

The calculation table shows matched attack classes, attack amount, armour used, and contribution. Unmatched classes with non-zero contribution are grouped under generic base-armour rows instead of exposing irrelevant class IDs. The extra per-class formula column has been removed.

This is a base-DAT class calculator, not a complete live-game combat simulator. It does not apply researched technologies, blacksmith upgrades, civilization technology effects, bonus-damage resistance, elevation, projectile hit/miss, blast/trample, or other runtime modifiers.

## Interface and accessibility

The interface uses a neutral Uber Base-inspired foundation, dark actions, strong text contrast, consistent spacing, custom controls, and pastel chord colours with dark outlines. Notes about the data and calculation model are behind the top-right information control.

The source-level accessibility work includes labelled search and form controls, keyboard-operable segment labels, focus indicators, a focus-managed information dialog, semantic comparison tables, scroll regions with accessible names, and reduced-motion support. See `ACCESSIBILITY_AUDIT.md` for details and the remaining manual checks.

## Run locally

Install Node.js 20+ and Python 3.11+ (Python is only needed to rebuild source data). From the project folder:

```powershell
npm install
npm test
python -m unittest discover -s tests -p "test_*.py"
npm run dev
```

To create a production build:

```powershell
npm run build
```

## Refresh the data after a game patch

Export the raw Gaia data from the game's `empires2_x2_p1.dat` file and English string table:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-extract.txt
.\.venv\Scripts\python.exe .\scripts\extract_dat.py `
  "C:\Program Files (x86)\Steam\steamapps\common\AoE2DE\resources\_common\dat\empires2_x2_p1.dat" `
  --strings "C:\Program Files (x86)\Steam\steamapps\common\AoE2DE\resources\en\strings\key-value\key-value-strings-utf8.txt" `
  --output .\raw-units.json
```

Then rebuild the curated browser roster using the civilization trees in this project:

```powershell
py .\scripts\build_roster.py .\raw-units.json `
  --tech-trees .\data\civ_tech_trees `
  --output .\public\data\units.json
```

The browser only loads `public/data/units.json`. Every visitor sees the same bundled roster.

## GitHub Pages

The included GitHub Actions workflow builds the Vite app and deploys `dist` when changes are pushed to `main`. Choose **GitHub Actions** as the Pages deployment source in repository settings.
