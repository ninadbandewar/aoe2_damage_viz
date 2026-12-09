#!/usr/bin/env python3
"""Export the canonical base attack/armour records from an AoE2 DE DAT.

Usage (PowerShell):
  python scripts/extract_dat.py "C:/path/to/empires2_x2_p1.dat"

Requires:
  python -m pip install "genieutils-py==0.1.2"

The extractor reads the Gaia unit table, which is the canonical shared table
used by AoE2 data tooling. It copies the base DAT record for each populated
unit ID. It does NOT apply researched technologies, blacksmith upgrades,
civilization technology effects, or scenario effects. Unit IDs that represent
separate stat records in the DAT remain separate (including elite-form
records when the DAT has a separate unit ID for them).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any


def humanize_debug_name(value: str | None, unit_id: int) -> str:
    raw = (value or '').strip().strip('\x00')
    if not raw:
        return f'Unit {unit_id}'
    raw = raw.replace('\\', '_').replace('-', '_')
    raw = re.sub(r'^(?:u|h|b|c|v|o|g|p|e)_+', '', raw, flags=re.IGNORECASE)
    raw = re.sub(r'^(?:inf|cav|arc|siege|ship|monk|bldg)_+', '', raw, flags=re.IGNORECASE)
    raw = re.sub(r'_+', ' ', raw).strip()
    if not raw:
        return f'Unit {unit_id}'
    return ' '.join(word.capitalize() for word in raw.split())


def safe_pairs(values: Any) -> list[dict[str, int]]:
    output: list[dict[str, int]] = []
    for item in values or []:
        class_id = getattr(item, 'class_', getattr(item, 'class', None))
        amount = getattr(item, 'amount', None)
        if class_id is None or amount is None:
            continue
        output.append({'class': int(class_id), 'amount': int(amount)})
    return output


def unit_record(unit: Any) -> dict[str, Any] | None:
    type50 = getattr(unit, 'type_50', None)
    if type50 is None:
        return None

    unit_id = int(getattr(unit, 'id', -1))
    if unit_id < 0:
        return None

    creatable = getattr(unit, 'creatable', None)
    raw_name = str(getattr(unit, 'name', '') or '')

    base_armor = getattr(type50, 'base_armor', None)
    if base_armor is None:
        raise RuntimeError(f'Unit {unit_id} has a Type50 record but no base_armor field.')

    return {
        'id': str(unit_id),
        'gameUnitId': unit_id,
        'name': humanize_debug_name(raw_name, unit_id),
        'debugName': raw_name,
        'unitType': 'Unit',
        'hitPoints': int(getattr(unit, 'hit_points', 0)),
        'baseArmor': int(base_armor),
        'displayedMeleeArmor': int(getattr(type50, 'displayed_melee_armour', 0)),
        'languageNameId': (
            int(getattr(unit, 'language_dll_name'))
            if getattr(unit, 'language_dll_name', None) is not None else None
        ),
        'displayedPierceArmor': (
            int(getattr(creatable, 'displayed_pierce_armour', 0))
            if creatable is not None else None
        ),
        'attacks': safe_pairs(getattr(type50, 'attacks', [])),
        'armours': safe_pairs(getattr(type50, 'armours', [])),
    }


def extract(input_path: Path) -> dict[str, Any]:
    try:
        from genieutils.datfile import DatFile
    except ImportError as exc:
        raise RuntimeError(
            'genieutils-py is not installed. Run: python -m pip install "genieutils-py==0.1.2"'
        ) from exc

    # The public API documents a path string; passing str is compatible with
    # both Windows and POSIX paths.
    dat = DatFile.parse(str(input_path))
    civs = getattr(dat, 'civs', None) or []
    if not civs:
        raise RuntimeError('The DAT parser returned no civilization tables.')

    # AoE2 data tooling uses civs[0] (Gaia) as the canonical shared unit table.
    # This avoids choosing arbitrary per-civilization duplicates by frequency.
    gaia = civs[0]
    gaia_name = str(getattr(gaia, 'name', '') or 'Gaia')
    if gaia_name.casefold() != 'gaia':
        for civ in civs:
            if str(getattr(civ, 'name', '') or '').casefold() == 'gaia':
                gaia = civ
                gaia_name = str(getattr(civ, 'name', '') or 'Gaia')
                break

    units: list[dict[str, Any]] = []
    skipped_without_type50 = 0
    for unit in getattr(gaia, 'units', []) or []:
        if unit is None:
            continue
        record = unit_record(unit)
        if record is None:
            skipped_without_type50 += 1
            continue
        units.append(record)

    # IDs should be unique inside the canonical Gaia table. Fail loudly instead
    # of letting duplicate IDs corrupt React keys or matchup lookup.
    seen: set[str] = set()
    duplicates: list[str] = []
    for unit in units:
        if unit['id'] in seen:
            duplicates.append(unit['id'])
        seen.add(unit['id'])
    if duplicates:
        raise RuntimeError(f'Duplicate unit IDs in Gaia table: {sorted(set(duplicates))[:20]}')

    units.sort(key=lambda item: (item['name'].casefold(), item['gameUnitId']))
    return {
        'schemaVersion': 1,
        'datasetStatus': 'dat-extracted',
        'source': input_path.name,
        'gameDataVersion': str(getattr(dat, 'version', 'Unknown')),
        'sourceCivilizationTable': gaia_name,
        'unitCount': len(units),
        'skippedRecordsWithoutType50': skipped_without_type50,
        'notes': [
            'Attack classes, armour classes, base armour, hit points, and displayed armour are copied from the canonical Gaia unit table in the DAT.',
            'No researched technology, blacksmith upgrade, civilization technology effect, or scenario modifier is applied.',
            'Separate unit IDs remain separate records; distinct base-stat records (including elite-form records represented separately in the DAT) are not merged.',
            'The dataset is a base DAT reference, not a full simulation of every in-game combat modifier.',
            'Names are derived from DAT debug names and may need a later localization/name-map pass.',
        ],
        'units': units,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dat_file', type=Path, help='Path to empires2_x2_p1.dat')
    parser.add_argument('--output', type=Path, default=Path('public/data/units.json'))
    args = parser.parse_args()

    if not args.dat_file.is_file():
        print(f'Input DAT file not found: {args.dat_file}', file=sys.stderr)
        return 2

    try:
        payload = extract(args.dat_file)
    except Exception as exc:
        print(f'Extraction failed: {exc}', file=sys.stderr)
        return 1

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f"Wrote {payload['unitCount']} units to {args.output}")
    print(f"DAT version: {payload['gameDataVersion']} | source table: {payload['sourceCivilizationTable']}")
    print(f"Skipped records without Type50 combat data: {payload['skippedRecordsWithoutType50']}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
