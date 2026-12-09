from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'extract_dat.py'
SPEC = spec_from_file_location('extract_dat', SCRIPT)
extract_dat = module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(extract_dat)


class ExtractorRecordTests(unittest.TestCase):
    def test_exports_base_armour_attack_classes_and_localized_name(self):
        unit = SimpleNamespace(
            id=359,
            name='HLBDM',
            language_dll_name=5100,
            unit_type=70,
            hit_points=60,
            type_50=SimpleNamespace(
                base_armor=10000,
                displayed_melee_armour=0,
                attacks=[SimpleNamespace(class_=4, amount=6), SimpleNamespace(class_=27, amount=32)],
                armours=[SimpleNamespace(class_=3, amount=0), SimpleNamespace(class_=4, amount=0)],
            ),
            creatable=SimpleNamespace(
                displayed_pierce_armour=0,
                train_locations=[SimpleNamespace(unit_id=82, train_time=22, button_id=4)],
            ),
        )
        record = extract_dat.unit_record(unit, {5100: 'Halberdier'})
        self.assertIsNotNone(record)
        self.assertEqual(record['gameUnitId'], 359)
        self.assertEqual(record['name'], 'Halberdier')
        self.assertEqual(record['languageNameId'], 5100)
        self.assertEqual(record['nameSource'], 'language strings')
        self.assertEqual(record['baseArmor'], 10000)
        self.assertTrue(record['isTrainable'])
        self.assertEqual(record['trainLocationCount'], 1)
        self.assertEqual(record['trainLocations'][0]['buildingId'], 82)
        self.assertEqual(record['attacks'], [{'class': 4, 'amount': 6}, {'class': 27, 'amount': 32}])

    def test_falls_back_to_debug_name_when_language_string_is_missing(self):
        unit = SimpleNamespace(
            id=448,
            name='SCOUT',
            language_dll_name=9999,
            hit_points=45,
            type_50=SimpleNamespace(base_armor=10000, displayed_melee_armour=0, attacks=[], armours=[]),
            creatable=None,
        )
        record = extract_dat.unit_record(unit, {})
        self.assertEqual(record['name'], 'Scout')
        self.assertEqual(record['nameSource'], 'DAT debug name')
        self.assertFalse(record['isTrainable'])

    def test_skips_units_without_type50_combat_record(self):
        unit = SimpleNamespace(id=1, name='Villager', type_50=None)
        self.assertIsNone(extract_dat.unit_record(unit, {}))

    def test_safe_pairs_accepts_empty_arrays(self):
        self.assertEqual(extract_dat.safe_pairs(None), [])

    def test_parses_key_value_strings(self):
        with tempfile.TemporaryDirectory() as tmp:
            strings_file = Path(tmp) / 'key-value-strings-utf8.txt'
            strings_file.write_text('5100 "Halberdier"\n5101 "John \\\"The Bold\\\""\n', encoding='utf-8')
            strings = extract_dat.parse_key_value_strings(strings_file)
        self.assertEqual(strings[5100], 'Halberdier')
        self.assertEqual(strings[5101], 'John "The Bold"')


if __name__ == '__main__':
    unittest.main()
