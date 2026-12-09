#!/usr/bin/env python3
"""Export base unit combat data from the canonical Gaia table in AoE2 DE.

PowerShell example:
  .\\.venv\\Scripts\\python.exe .\\scripts\\extract_dat.py `
    "C:\\Program Files (x86)\\Steam\\steamapps\\common\\AoE2DE\\resources\\_common\\dat\\empires2_x2_p1.dat" `
    --strings "C:\\Program Files (x86)\\Steam\\steamapps\\common\\AoE2DE\\resources\\en\\strings\\key-value\\key-value-strings-utf8.txt" `
    --output .\\public\\data\\units.json

Requires:
  python -m pip install "genieutils-py==0.1.2"

The export contains base DAT stats only. It does not apply researched
technologies, blacksmith upgrades, civilization technology effects, or
scenario modifiers. Every unit ID in the canonical Gaia table is retained;
unit forms are not merged merely because they look like upgrades.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

STRING_LINE = re.compile(r'^\s*(\d+)\s+"((?:\\.|[^"\\])*)"\s*$')


def safe_int(value: Any, default: int | None = None) -> int | None:
    try:
        if value is None:
            return default
        return int(value)
    except (TypeError, ValueError):
        return default


def parse_key_value_strings(path: Path | None) -> dict[int, str]:
    """Read AoE2's plain-text key-value string table."""
    if path is None:
        return {}
    if not path.is_file():
        raise FileNotFoundError(f'Language strings file not found: {path}')

    strings: dict[int, str] = {}
    text = path.read_text(encoding='utf-8-sig', errors='replace')
    for line in text.splitlines():
        match = STRING_LINE.match(line)
        if not match:
            continue
        string_id = int(match.group(1))
        quoted_value = '"' + match.group(2) + '"'
        try:
            value = json.loads(quoted_value)
        except json.JSONDecodeError:
            value = match.group(2).replace('\\"', '"').replace('\\\\', '\\')
        strings[string_id] = value
    return strings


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


def get_train_locations(creatable: Any) -> list[dict[str, int | None]]:
    if creatable is None:
        return []
    locations = getattr(creatable, 'train_locations', None) or []
    result: list[dict[str, int | None]] = []
    for loc in locations:
        result.append({
            'buildingId': safe_int(getattr(loc, 'unit_id', getattr(loc, 'building_id', None))),
            'trainTime': safe_int(getattr(loc, 'train_time', getattr(loc, 'time', None))),
            'buttonId': safe_int(getattr(loc, 'button_id', getattr(loc, 'button', None))),
        })
    return result


def unit_record(unit: Any, strings: dict[int, str]) -> dict[str, Any] | None:
    type50 = getattr(unit, 'type_50', None)
    if type50 is None:
        return None

    unit_id = safe_int(getattr(unit, 'id', None), -1)
    if unit_id is None or unit_id < 0:
        return None

    creatable = getattr(unit, 'creatable', None)
    raw_debug_name = str(getattr(unit, 'name', '') or '')
    language_name_id = safe_int(getattr(unit, 'language_dll_name', None))
    localized_name = strings.get(language_name_id) if language_name_id is not None else None
    base_armor = getattr(type50, 'base_armor', None)
    if base_armor is None:
        raise RuntimeError(f'Unit {unit_id} has a Type50 record but no base_armor field.')

    train_locations = get_train_locations(creatable)
    raw_unit_type = getattr(unit, 'unit_type', None)

    return {
        'id': str(unit_id),
        'gameUnitId': unit_id,
        'name': localized_name or humanize_debug_name(raw_debug_name, unit_id),
        'debugName': raw_debug_name,
        'languageNameId': language_name_id,
        'nameSource': 'language strings' if localized_name else 'DAT debug name',
        'unitType': 'Unit',
        'datUnitType': safe_int(raw_unit_type),
        'hasCreatableData': creatable is not None,
        'trainLocationCount': len(train_locations),
        'trainLocations': train_locations,
        'isTrainable': len(train_locations) > 0,
        'hitPoints': safe_int(getattr(unit, 'hit_points', 0), 0),
        'baseArmor': int(base_armor),
        'displayedMeleeArmor': safe_int(getattr(type50, 'displayed_melee_armour', 0), 0),
        'displayedPierceArmor': (
            safe_int(getattr(creatable, 'displayed_pierce_armour', 0), 0)
            if creatable is not None else None
        ),
        'attacks': safe_pairs(getattr(type50, 'attacks', [])),
        'armours': safe_pairs(getattr(type50, 'armours', [])),
    }


def extract(input_path: Path, strings_path: Path | None = None) -> dict[str, Any]:
    try:
        from genieutils.datfile import DatFile
    except ImportError as exc:
        raise RuntimeError(
            'genieutils-py is not installed. Run: python -m pip install "genieutils-py==0.1.2"'
        ) from exc

    strings = parse_key_value_strings(strings_path)
    dat = DatFile.parse(str(input_path))
    civs = getattr(dat, 'civs', None) or []
    if not civs:
        raise RuntimeError('The DAT parser returned no civilization tables.')

    gaia = next((c for c in civs if str(getattr(c, 'name', '') or '').casefold() == 'gaia'), civs[0])
    gaia_name = str(getattr(gaia, 'name', '') or 'Gaia')

    units: list[dict[str, Any]] = []
    skipped_without_type50 = 0
    for unit in getattr(gaia, 'units', []) or []:
        if unit is None:
            continue
        record = unit_record(unit, strings)
        if record is None:
            skipped_without_type50 += 1
            continue
        units.append(record)

    seen: set[str] = set()
    duplicates: list[str] = []
    for unit in units:
        if unit['id'] in seen:
            duplicates.append(unit['id'])
        seen.add(unit['id'])
    if duplicates:
        raise RuntimeError(f'Duplicate unit IDs in Gaia table: {sorted(set(duplicates))[:20]}')

    units.sort(key=lambda item: (item['name'].casefold(), item['gameUnitId']))
    localized_count = sum(u['nameSource'] == 'language strings' for u in units)
    trainable_count = sum(u['isTrainable'] for u in units)
    return {
        'schemaVersion': 2,
        'datasetStatus': 'dat-extracted',
        'source': input_path.name,
        'gameDataVersion': str(getattr(dat, 'version', 'Unknown')),
        'sourceCivilizationTable': gaia_name,
        'unitCount': len(units),
        'skippedRecordsWithoutType50': skipped_without_type50,
        'localizedNameCount': localized_count,
        'trainableRecordCount': trainable_count,
        'languageStringsSource': strings_path.name if strings_path else None,
        'notes': [
            'Attack classes, armour classes, base armour, hit points, and displayed armour are copied from the canonical Gaia unit table in the DAT.',
            'Names use language_dll_name looked up in the supplied key-value strings file when available; otherwise the DAT debug name is retained.',
            'Train-location metadata is exported to help distinguish playable/trainable units from projectiles, visual helpers, and scenario objects.',
            'No researched technology, blacksmith upgrade, civilization technology effect, or scenario modifier is applied.',
            'Separate unit IDs remain separate records; no unit evolution or upgrade family is merged.',
            'The dataset is a base DAT reference, not a full simulation of every in-game combat modifier.',
        ],
        'units': units,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dat_file', type=Path, help='Path to empires2_x2_p1.dat')
    parser.add_argument('--strings', type=Path, help='Optional path to key-value-strings-utf8.txt for localized names')
    parser.add_argument('--output', type=Path, default=Path('public/data/units.json'))
    args = parser.parse_args()

    if not args.dat_file.is_file():
        print(f'Input DAT file not found: {args.dat_file}', file=sys.stderr)
        return 2

    try:
        payload = extract(args.dat_file, args.strings)
    except Exception as exc:
        print(f'Extraction failed: {exc}', file=sys.stderr)
        return 1

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f"Wrote {payload['unitCount']} units to {args.output}")
    print(f"DAT version: {payload['gameDataVersion']} | source table: {payload['sourceCivilizationTable']}")
    print(f"Localized names: {payload['localizedNameCount']} | records with train locations: {payload['trainableRecordCount']}")
    print(f"Skipped records without Type50 combat data: {payload['skippedRecordsWithoutType50']}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
