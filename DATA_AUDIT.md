# Damage Atlas V1.6 — data and network audit

## Source and scope

- Raw source: AoE2 DE `empires2_x2_p1.dat`, canonical Gaia table.
- Raw DAT records inspected: **1,530**.
- English strings source: `key-value-strings-utf8.txt`.
- Civilization technology-tree files supplied: **58**.
- Explicitly excluded civilizations: **Spartans** and **Thracians**.
- Included civilization trees: **56**.
- Tree-referenced DAT unit IDs before duplicate consolidation: **248**.

The selected roster is the union of `Use Type = Unit` nodes marked `ResearchedCompleted` or `ResearchRequired` across the included trees. Building nodes are ignored. Campaign, scenario, helper, and other DAT records not referenced by the included civilization trees are excluded.

## Roster and evolution-line counts

| Roster step | Count |
|---|---:|
| Raw DAT records inspected | 1,530 |
| Included civilization trees | 56 |
| Tree-referenced DAT unit IDs | 248 |
| Exact combat-equivalent duplicate groups merged | 12 |
| Individual records after duplicate consolidation | **236** |
| Combat units | 228 |
| Support units | 7 |
| Workers | 1 |
| Buildings in the unit diagram | 0 |
| Evolution lines shown in the ring | **121** |
| Multi-form evolution lines | 92 |
| Additional form entries grouped into those lines | 115 |
| Positive directed evolution-line relationships | **1,745** |

### Exact duplicate groups merged

These records have matching combat-relevant data under the roster builder's equivalence rule. Original IDs remain searchable and are preserved in `sourceUnitIds` and `alternateDatIds`.

| Visible unit | Merged DAT IDs |
|---|---|
| Spearman | 93, 1786 |
| Pikeman | 358, 1787 |
| Halberdier | 359, 1788 |
| Konnik | 1225, 1254 |
| Elite Konnik | 1227, 1255 |
| Elite Kipchak | 1233, 1260 |
| Huskarl | 41, 759 |
| Elite Huskarl | 555, 761 |
| Tarkan | 755, 886 |
| Elite Tarkan | 757, 887 |
| Serjeant | 1658, 1660 |
| Elite Serjeant | 1659, 1661 |

### Evolution grouping

Evolution lines are derived from explicit `Link ID` relationships in the supplied civilization technology trees. The builder follows links whose `Link Node Type` identifies another unit node: `Unit`, `UnitUpgrade`, `UniqueUnit`, or `RegionalUnit`. It does not depend on the child `Node Type`, because some valid upgrade nodes omit that field. Building-tech and research links are ignored.

Examples of groups now verified:

- Spearman → Pikeman → Halberdier
- Archer → Crossbowman → Arbalester
- Knight → Cavalier → Paladin (including Savar where linked by the tree)
- Camel Archer → Elite Camel Archer
- Fire Lancer → Elite Fire Lancer
- Mounted Crossbowman → Heavy Mounted Crossbowman
- Hussite Wagon → Elite Hussite Wagon

The longest grouped lines include Militia (6 forms), Champi Scout (4 forms), and several 4-form cavalry lines. They remain one diagram segment each, with their forms individually available in the inspector and comparison matrix.

All 236 individual records retain their own attack, armour, HP, and DAT identifiers. Grouping changes the visible diagram node only; it does not make standard and upgraded combat statistics identical.

## Chord network rules

### Default graph

Every one of the 121 evolution lines gets an equal angular ring span. The full graph contains 1,745 positive directed relationships.

For each directed line pair, the matrix value is the maximum positive net bonus-class damage among all attacker-form and defender-form pairings across those two lines. The exact pair that produced this maximum is retained for ribbon selection.

The source and target endpoints are allocated in separate normalized lanes. This keeps arcs equal-sized while retaining the relative distribution of outgoing relationships at the attacker and incoming relationships at the defender. Ribbon width is therefore a relative encoding and should not be interpreted as exact damage.

### Focused search

A search resolves to one exact DAT form and its parent evolution line. The focused matrix is rebuilt using only that exact selected form:

- Outgoing relationships compare the searched form against each form in each neighbouring line.
- Incoming relationships compare each form in a neighbouring line against the searched form.
- A neighbouring line appears only when at least one of its forms has positive bonus damage in that direction.
- No neighbour-to-neighbour relationships are shown.

The visible relationship lists use that same exact selected-form logic. Each list row displays the values for the neighbouring line's individual forms; expanding it reveals the full attacker-form × defender-form matrix. This distinguishes normal from Elite targets and attackers. For a pairing where both sides have several forms, the matrix contains every combination.

## Damage calculation

For each attacker class, the defender's matching armour class is used when present; otherwise the defender's actual DAT `baseArmor` is used. The per-class contribution is:

```text
max(min(0, attack), attack - armour)
```

Final calculated damage is `max(sum(all class contributions), 1)`. Base/special-base classes are 3, 4, 31, and 33. Remaining class contributions are bonus damage. Only positive net bonus-class damage forms ribbons.

The visible calculation table lists matched attack/armour classes individually. Non-zero unmatched contributions are grouped under generic labels rather than exposing unmatched class IDs. The formula column has been removed from the table.

## Spot checks

| Attacker | Defender | Base contribution | Net bonus | Calculated damage |
|---|---|---:|---:|---:|
| Halberdier (359) | War Elephant (239) | 5 | 60 | 65 |
| War Elephant (239) | Halberdier (359) | 15 | -3 | 12 |

The reverse matchup retains the DAT's negative class-39 attack value; negative attack modifiers are not dropped.

## Known limitations

This remains a base-DAT matchup calculator, not a complete live-game combat simulator. It excludes bonus-damage resistance attributes, blast attenuation, trample, elevation, projectile hit/miss, terrain, and other runtime modifiers. The Flaming Camel's in-game blast attenuation is not included in its ordinary class calculation. More in-game spot tests are recommended.
