#!/usr/bin/env python3
"""Build the standard-civilization unit roster from DAT + CivTechTrees exports.

The browser roster is the union of unit nodes that are available or researchable
in at least one supplied civilization tech tree. Building nodes and unit records
not referenced by any playable civilization tree are excluded. Exact duplicate
records with the same display name and combat stats are represented once, while
all source DAT IDs and civ availability remain traceable in metadata.
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

AVAILABLE_STATUSES = {"ResearchedCompleted", "ResearchRequired"}
EXCLUDED_CIVILIZATIONS = {"SPARTANS", "THRACIANS"}
BASE_CLASSES = {3, 4, 31, 33}


def as_int(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def normalized_pairs(values: Any) -> tuple[tuple[int, int], ...]:
    pairs = []
    for item in values or []:
        if not isinstance(item, dict):
            continue
        pairs.append((as_int(item.get("class"), -1), as_int(item.get("amount"))))
    return tuple(sorted(pairs))


def combat_signature(
    unit: dict[str, Any],
    display_name: str,
    negative_armour_classes: set[int],
) -> tuple[Any, ...]:
    """Combat-relevant fields, excluding inert zero-attack placeholders.

    A zero attack row can only change damage if a defender has negative armour
    for that class. Classes with negative armour in this playable roster are
    kept significant; other zero rows are ignored for duplicate detection.
    """
    attacks = tuple(sorted(
        (as_int(row.get("class"), -1), as_int(row.get("amount")))
        for row in (unit.get("attacks") or [])
        if as_int(row.get("amount")) != 0 or as_int(row.get("class"), -1) in negative_armour_classes
    ))
    return (
        display_name.strip().casefold(),
        as_int(unit.get("hitPoints")),
        as_int(unit.get("baseArmor"), 10000),
        as_int(unit.get("displayedMeleeArmor")),
        None if unit.get("displayedPierceArmor") is None else as_int(unit.get("displayedPierceArmor")),
        attacks,
        normalized_pairs(unit.get("armours")),
    )


def read_civilization_trees(tree_dir: Path) -> tuple[dict[int, dict[str, Any]], list[str], list[str], set[tuple[int, int]]]:
    if not tree_dir.is_dir():
        raise FileNotFoundError(f"Civilization tech-tree directory not found: {tree_dir}")
    files = sorted(tree_dir.glob("*.json"))
    if not files:
        raise ValueError(f"No civilization JSON files found in {tree_dir}")

    availability: dict[int, dict[str, Any]] = {}
    civ_names: list[str] = []
    # These two tree exports are intentionally not part of the standard roster.
    # Keep them recorded as exclusions even when their files were removed from
    # the supplied tree folder before packaging.
    excluded_civs: list[str] = sorted(EXCLUDED_CIVILIZATIONS)
    evolution_edges: set[tuple[int, int]] = set()
    for path in files:
        tree = json.loads(path.read_text(encoding="utf-8"))
        civ = str(tree.get("civ_id") or path.stem).strip().upper()
        if not civ:
            raise ValueError(f"Missing civ_id in {path.name}")
        if civ in EXCLUDED_CIVILIZATIONS:
            continue
        civ_names.append(civ)
        rows = tree.get("civ_techs_units")
        if not isinstance(rows, list):
            raise ValueError(f"Missing civ_techs_units list in {path.name}")

        for row in rows:
            if not isinstance(row, dict) or row.get("Use Type") != "Unit":
                continue
            if row.get("Node Status") not in AVAILABLE_STATUSES:
                continue
            raw_id = row.get("Node ID")
            try:
                unit_id = int(raw_id)
            except (TypeError, ValueError):
                continue
            entry = availability.setdefault(unit_id, {"civs": set(), "names": Counter(), "statuses": set(), "nodeTypes": set(), "buildingIds": set()})
            entry["civs"].add(civ)
            building_id = row.get("Building ID")
            if building_id is not None:
                try:
                    entry["buildingIds"].add(int(building_id))
                except (TypeError, ValueError):
                    pass
            name = str(row.get("Name") or "").strip()
            if name:
                entry["names"][name] += 1
            entry["statuses"].add(str(row.get("Node Status")))
            entry["nodeTypes"].add(str(row.get("Node Type") or "Unspecified"))

            # CivTechTrees encode evolution chains through Link ID. The child
            # may be a Unit, UnitUpgrade, UniqueUnit, or RegionalUnit; the link type
            # identifies whether the target is another unit node. Some valid
            # upgrades (for example Elite Cannon Galleon) also omit Node Type,
            # so do not gate this on the child node type. BuildingTech and
            # Research links are deliberately ignored.
            link_type = str(row.get("Link Node Type") or "")
            link_id = row.get("Link ID")
            if link_type in {"Unit", "UnitUpgrade", "UniqueUnit", "RegionalUnit"} and link_id is not None:
                try:
                    parent_id = int(link_id)
                except (TypeError, ValueError):
                    parent_id = None
                if parent_id is not None and parent_id != unit_id:
                    evolution_edges.add((unit_id, parent_id))

    if len(set(civ_names)) != len(civ_names):
        raise ValueError("Duplicate civilization IDs found in tech-tree directory.")
    return availability, sorted(civ_names), excluded_civs, evolution_edges


def build_roster(source: dict[str, Any], tech_trees: Path) -> dict[str, Any]:
    raw_units = source.get("units")
    if not isinstance(raw_units, list):
        raise ValueError('Input JSON must contain a "units" array.')

    by_id: dict[int, dict[str, Any]] = {}
    for original in raw_units:
        if not isinstance(original, dict):
            continue
        unit_id = as_int(original.get("gameUnitId", original.get("id")), -1)
        if unit_id < 0:
            continue
        if unit_id in by_id:
            raise ValueError(f"Duplicate unit ID in raw Gaia export: {unit_id}")
        by_id[unit_id] = original

    availability, civ_names, excluded_civs, evolution_edges = read_civilization_trees(tech_trees)
    missing_ids = sorted(set(availability) - set(by_id))
    if missing_ids:
        raise ValueError(
            "Tech-tree unit IDs are missing from the raw DAT export: "
            + ", ".join(map(str, missing_ids[:30]))
            + (" …" if len(missing_ids) > 30 else "")
        )

    negative_armour_classes = {
        as_int(row.get("class"), -1)
        for unit_id in availability
        for row in (by_id[unit_id].get("armours") or [])
        if as_int(row.get("amount")) < 0
    }

    # A tree's localized/display label is authoritative for UI naming. It also
    # cleans up internal DAT aliases such as 'Villager (Male)' and 'Xport'.
    grouped: dict[tuple[Any, ...], list[dict[str, Any]]] = defaultdict(list)
    for unit_id, tree_info in availability.items():
        original = by_id[unit_id]
        tree_name = tree_info["names"].most_common(1)[0][0] if tree_info["names"] else str(original.get("name") or f"Unit {unit_id}")
        unit = dict(original)
        unit["id"] = str(unit_id)
        unit["gameUnitId"] = unit_id
        unit["name"] = tree_name
        signature = combat_signature(unit, tree_name, negative_armour_classes)
        grouped[signature].append({
            "unit": unit,
            "tree": tree_info,
            "unitId": unit_id,
        })

    selected: list[dict[str, Any]] = []
    merged_groups: list[dict[str, Any]] = []
    for signature, records in grouped.items():
        # Prefer the record used by the most civs; break ties by lowest DAT ID.
        records.sort(key=lambda item: (-len(item["tree"]["civs"]), item["unitId"]))
        canonical = dict(records[0]["unit"])
        all_ids = sorted(item["unitId"] for item in records)
        civs = sorted({civ for item in records for civ in item["tree"]["civs"]})
        display_name = canonical["name"].strip()
        attacks = canonical.get("attacks") or []
        has_positive_attack = any(as_int(row.get("amount")) > 0 for row in attacks)
        has_positive_bonus_attack = any(
            as_int(row.get("amount")) > 0 and as_int(row.get("class"), -1) not in BASE_CLASSES
            for row in attacks
        )

        # Keep the worker visible as a single standard unit, not as a DAT-gender variant.
        category = "Worker" if display_name.casefold() == "villager" else ("Combat unit" if has_positive_attack else "Support")
        canonical.update({
            "id": str(records[0]["unitId"]),
            "gameUnitId": records[0]["unitId"],
            "sourceUnitIds": all_ids,
            "alternateDatIds": [unit_id for unit_id in all_ids if unit_id != records[0]["unitId"]],
            "civilizations": civs,
            "displayCategory": category,
            "hasPositiveAttack": has_positive_attack,
            "hasPositiveBonusAttack": has_positive_bonus_attack,
        })
        canonical["availableBuildingIds"] = sorted({
            building_id for item in records for building_id in item["tree"].get("buildingIds", set())
        })
        selected.append(canonical)

        if len(records) > 1:
            merged_groups.append({
                "name": display_name,
                "canonicalId": records[0]["unitId"],
                "mergedIds": all_ids,
                "civilizations": civs,
            })

    # Build evolution families from explicit Link ID relationships. Combat forms
    # remain separate records with their own DAT stats; only the diagram groups
    # them into one segment. Exact duplicate DAT copies are already collapsed
    # above, so map every original ID back to its visible form before unioning.
    id_to_form: dict[int, int] = {}
    form_by_id: dict[int, dict[str, Any]] = {}
    for unit in selected:
        canonical_id = as_int(unit.get("gameUnitId"), -1)
        form_by_id[canonical_id] = unit
        for source_id in unit.get("sourceUnitIds", [canonical_id]):
            id_to_form[as_int(source_id, -1)] = canonical_id

    parent_by_form: dict[int, set[int]] = defaultdict(set)
    for child_raw, parent_raw in evolution_edges:
        child = id_to_form.get(child_raw)
        parent = id_to_form.get(parent_raw)
        if child is not None and parent is not None and child != parent:
            parent_by_form[child].add(parent)

    parent: dict[int, int] = {form_id: form_id for form_id in form_by_id}

    def find_root(value: int) -> int:
        while parent[value] != value:
            parent[value] = parent[parent[value]]
            value = parent[value]
        return value

    def union_forms(left: int, right: int) -> None:
        left_root = find_root(left)
        right_root = find_root(right)
        if left_root != right_root:
            # Stable union makes family IDs reproducible between builds.
            low, high = sorted((left_root, right_root))
            parent[high] = low

    for child, parents in parent_by_form.items():
        for parent_id in parents:
            union_forms(child, parent_id)

    components: dict[int, list[int]] = defaultdict(list)
    for form_id in form_by_id:
        components[find_root(form_id)].append(form_id)

    evolution_family_count = 0
    evolution_group_count = 0
    for component_ids in components.values():
        component_set = set(component_ids)
        roots = sorted(form_id for form_id in component_ids if not (parent_by_form.get(form_id, set()) & component_set))
        if not roots:
            roots = [min(component_ids)]

        # Find the shortest evolution depth from any base form. This naturally
        # handles multi-stage lines (e.g. Militia -> Champion -> Legionary).
        children: dict[int, set[int]] = defaultdict(set)
        for child_id in component_ids:
            for parent_id in parent_by_form.get(child_id, set()):
                if parent_id in component_set:
                    children[parent_id].add(child_id)
        depths: dict[int, int] = {}
        frontier = [(root_id, 0) for root_id in roots]
        while frontier:
            current, depth = frontier.pop(0)
            if current in depths and depths[current] <= depth:
                continue
            depths[current] = depth
            frontier.extend((child_id, depth + 1) for child_id in sorted(children.get(current, set())))
        for form_id in component_ids:
            depths.setdefault(form_id, 0)

        base_form_id = min(roots, key=lambda form_id: (str(form_by_id[form_id].get("name", "")).casefold(), form_id))
        family_name = str(form_by_id[base_form_id].get("name") or f"Unit line {base_form_id}")
        family_id = str(base_form_id)
        ordered_forms = sorted(component_ids, key=lambda form_id: (depths[form_id], str(form_by_id[form_id].get("name", "")).casefold(), form_id))
        for form_id in component_ids:
            unit = form_by_id[form_id]
            unit["evolutionFamilyId"] = family_id
            unit["evolutionFamilyName"] = family_name
            unit["evolutionOrder"] = depths[form_id]
            unit["evolutionFamilyFormIds"] = ordered_forms
        evolution_family_count += 1
        if len(component_ids) > 1:
            evolution_group_count += 1

    # The tech trees use a few identical display names for different playable
    # records. Add descriptive qualifiers rather than exposing DAT IDs.
    same_name_counts = Counter(str(unit.get("name", "")).casefold() for unit in selected)
    for unit in selected:
        name_key = str(unit.get("name", "")).casefold()
        if same_name_counts[name_key] < 2:
            unit["displayName"] = unit["name"]
            continue
        buildings = set(unit.get("availableBuildingIds", []))
        qualifier = None
        if buildings.intersection({2119, 2172}):
            qualifier = "Antiquity"
        elif name_key == "huskarl":
            qualifier = "Barracks" if 12 in buildings else "Castle"
        unit["displayName"] = f"{unit['name']} · {qualifier}" if qualifier else unit["name"]

    selected.sort(key=lambda item: (str(item.get("displayName", item.get("name", ""))).casefold(), as_int(item.get("gameUnitId"))))
    category_counts = Counter(unit["displayCategory"] for unit in selected)
    localized_count = sum(unit.get("nameSource") == "language strings" for unit in selected)
    excluded_ids = sorted(set(by_id) - set(availability))

    return {
        "schemaVersion": 5,
        "datasetStatus": "standard-civilization-unit-roster",
        "source": source.get("source", "empires2_x2_p1.dat"),
        "gameDataVersion": source.get("gameDataVersion", "Unknown"),
        "sourceCivilizationTable": source.get("sourceCivilizationTable", "Gaia"),
        "sourceUnitCount": len(raw_units),
        "civilizationCount": len(civ_names),
        "civilizations": civ_names,
        "excludedCivilizations": excluded_civs,
        "uniqueTechTreeUnitIds": len(availability),
        "unitCountBeforeDuplicateMerge": len(availability),
        "unitCount": len(selected),
        "categoryCounts": dict(sorted(category_counts.items())),
        "localizedNameCount": localized_count,
        "excludedRawRecordCount": len(excluded_ids),
        "excludedRawUnitIds": excluded_ids,
        "mergedDuplicateGroupCount": len(merged_groups),
        "mergedDuplicateRecordCount": sum(len(group["mergedIds"]) - 1 for group in merged_groups),
        "evolutionFamilyCount": evolution_family_count,
        "multiFormEvolutionFamilyCount": evolution_group_count,
        "mergedDuplicateGroups": merged_groups,
        "rosterRules": [
            "The roster is the union of Use Type=Unit nodes marked ResearchedCompleted or ResearchRequired across all supplied civilization tech trees.",
            "Nodes marked NotAvailable are excluded unless the same unit is available in another civilization.",
            "Building nodes are excluded; the diagram contains units and support units only.",
            "Spartans and Thracians are explicitly excluded from this standard-civilization roster.",
            "Campaign/scenario/helper records not referenced by a playable civilization tech tree are excluded.",
            "Combat-equivalent duplicates are merged only when the displayed name, HP, base armour, displayed melee/pierce armour, and armour classes match; inert zero-attack placeholders are ignored unless a playable defender has negative armour for that class.",
            "All original DAT IDs are retained in sourceUnitIds and alternateDatIds for traceability.",
            "Unit evolution chains are grouped into one diagram segment using explicit CivTechTrees Link ID relationships. Every form remains an individual record with its own combat stats in the inspector.",
            "When searching, only incoming and outgoing matchups for the exact selected DAT form are drawn; the evolution line remains a single segment.",
            "Base DAT stats only: no researched technologies, blacksmith upgrades, civilization technology effects, or scenario modifiers are applied.",
        ],
        "damageModel": {
            "baseAttackClasses": sorted(BASE_CLASSES),
            "formula": "classContribution = max(min(0, attack), attack - armour); finalDamage = max(sum(classContribution), 1)",
            "missingArmourClass": "Use the defender's DAT baseArmor value.",
            "bonusDamage": "Sum of class contributions except classes 3, 4, 31 and 33.",
            "ribbonWidth": "In the unsearched network, each line-pair ribbon represents the strongest form-to-form bonus-damage matchup between two evolution lines. Source endpoints are normalized within each attacker's outgoing lane and target endpoints within each defender's incoming lane, so ribbons can taper. In search mode, edges are recalculated for the exact searched form only. Absolute damage remains available on selection.",
            "caveat": "Does not apply bonus-damage resistance attributes, elevation, projectile hit/miss, blast/trample, or other runtime modifiers.",
        },
        "units": selected,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input_json", type=Path, help="Raw JSON produced by scripts/extract_dat.py")
    parser.add_argument("--tech-trees", type=Path, required=True, help="Directory containing one JSON file per playable civilization")
    parser.add_argument("--output", type=Path, default=Path("public/data/units.json"))
    args = parser.parse_args()

    if not args.input_json.is_file():
        print(f"Input JSON not found: {args.input_json}", file=sys.stderr)
        return 2

    try:
        source = json.loads(args.input_json.read_text(encoding="utf-8"))
        payload = build_roster(source, args.tech_trees)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except Exception as exc:
        print(f"Roster build failed: {exc}", file=sys.stderr)
        return 1

    print(f"Built {payload['unitCount']} visible units from {payload['sourceUnitCount']} Gaia DAT records.")
    print(f"Civilizations: {payload['civilizationCount']} | excluded: {', '.join(payload['excludedCivilizations']) or 'none'} | tech-tree unit IDs: {payload['uniqueTechTreeUnitIds']}")
    print("Categories: " + ", ".join(f"{k}: {v}" for k, v in payload["categoryCounts"].items()))
    print(f"Merged duplicate groups: {payload['mergedDuplicateGroupCount']} ({payload['mergedDuplicateRecordCount']} extra records removed)")
    print(f"Excluded raw DAT records: {payload['excludedRawRecordCount']}")
    print(f"Output: {args.output.resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
