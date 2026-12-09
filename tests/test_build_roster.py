from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import json
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "build_roster.py"
SPEC = spec_from_file_location("build_roster", SCRIPT)
module = module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(module)


def record(unit_id, name, hp, attacks=None, armours=None):
    return {
        "id": str(unit_id),
        "gameUnitId": unit_id,
        "name": name,
        "hitPoints": hp,
        "baseArmor": 10000,
        "displayedMeleeArmor": 0,
        "displayedPierceArmor": 0,
        "attacks": attacks or [{"class": 4, "amount": 5}],
        "armours": armours or [{"class": 4, "amount": 0}],
        "nameSource": "language strings",
    }


class RosterBuilderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.tree_dir = Path(self.temp.name)
        (self.tree_dir / "CIV_A.json").write_text(json.dumps({
            "civ_id": "CIV_A",
            "civ_techs_units": [
                {"Use Type": "Unit", "Node Status": "ResearchedCompleted", "Node ID": 10, "Name": "Pikeman", "Building ID": 12},
                {"Use Type": "Unit", "Node Status": "ResearchedCompleted", "Node ID": 11, "Name": "Pikeman", "Building ID": 1665},
                {"Use Type": "Unit", "Node Status": "ResearchRequired", "Node Type": "UnitUpgrade", "Link Node Type": "Unit", "Link ID": 10, "Node ID": 12, "Name": "Elite Pikeman", "Building ID": 12},
                {"Use Type": "Unit", "Node Status": "NotAvailable", "Node ID": 13, "Name": "Campaign Hero", "Building ID": 82},
                {"Use Type": "Building", "Node Status": "ResearchedCompleted", "Node ID": 14, "Name": "Archery Range", "Building ID": 87},
                {"Use Type": "Unit", "Node Status": "ResearchedCompleted", "Node Type": "RegionalUnit", "Link Node Type": "BuildingTech", "Link ID": None, "Node ID": 16, "Name": "Fire Lancer", "Building ID": 82},
                {"Use Type": "Unit", "Node Status": "ResearchedCompleted", "Node Type": "RegionalUnit", "Link Node Type": "RegionalUnit", "Link ID": 16, "Node ID": 17, "Name": "Elite Fire Lancer", "Building ID": 82},
            ],
        }), encoding="utf-8")
        (self.tree_dir / "CIV_B.json").write_text(json.dumps({
            "civ_id": "CIV_B",
            "civ_techs_units": [
                {"Use Type": "Unit", "Node Status": "ResearchedCompleted", "Node ID": 10, "Name": "Pikeman", "Building ID": 12},
            ],
        }), encoding="utf-8")
        (self.tree_dir / "SPARTANS.json").write_text(json.dumps({
            "civ_id": "SPARTANS",
            "civ_techs_units": [
                {"Use Type": "Unit", "Node Status": "ResearchedCompleted", "Node ID": 13, "Name": "Campaign Hero", "Building ID": 82},
            ],
        }), encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def test_filters_to_civ_tree_and_merges_only_exact_combat_duplicates(self):
        raw = {
            "source": "empires2_x2_p1.dat",
            "gameDataVersion": "VER 8.9",
            "units": [
                record(10, "Pikeman", 55, [{"class": 27, "amount": 22}, {"class": 4, "amount": 4}]),
                record(11, "Pikeman", 55, [{"class": 27, "amount": 22}, {"class": 4, "amount": 4}]),
                record(12, "Elite Pikeman", 70, [{"class": 27, "amount": 25}, {"class": 4, "amount": 4}]),
                record(13, "Campaign Hero", 100),
                record(14, "Archery Range", 1000),
                record(15, "Villager", 25),
                record(16, "Fire Lancer", 60),
                record(17, "Elite Fire Lancer", 80),
            ],
        }
        roster = module.build_roster(raw, self.tree_dir)
        self.assertEqual(roster["civilizationCount"], 2)
        self.assertEqual(roster["excludedCivilizations"], ["SPARTANS", "THRACIANS"])
        self.assertEqual(roster["uniqueTechTreeUnitIds"], 5)
        self.assertEqual(roster["unitCount"], 4)
        pikeman = next(unit for unit in roster["units"] if unit["name"] == "Pikeman")
        self.assertEqual(pikeman["sourceUnitIds"], [10, 11])
        self.assertEqual(pikeman["alternateDatIds"], [11])
        self.assertEqual(pikeman["civilizations"], ["CIV_A", "CIV_B"])
        self.assertEqual({unit["name"] for unit in roster["units"]}, {"Pikeman", "Elite Pikeman", "Fire Lancer", "Elite Fire Lancer"})
        self.assertEqual(roster["mergedDuplicateGroupCount"], 1)
        self.assertEqual(roster["evolutionFamilyCount"], 2)
        self.assertEqual(roster["multiFormEvolutionFamilyCount"], 2)
        elite = next(unit for unit in roster["units"] if unit["name"] == "Elite Pikeman")
        self.assertEqual(pikeman["evolutionFamilyId"], elite["evolutionFamilyId"])
        self.assertEqual(pikeman["evolutionFamilyName"], "Pikeman")
        self.assertEqual(elite["evolutionOrder"], 1)
        self.assertNotIn(13, [unit["gameUnitId"] for unit in roster["units"]])
        self.assertNotIn(14, [unit["gameUnitId"] for unit in roster["units"]])
        self.assertNotIn(15, [unit["gameUnitId"] for unit in roster["units"]])
        fire_lancer = next(unit for unit in roster["units"] if unit["name"] == "Fire Lancer")
        elite_fire_lancer = next(unit for unit in roster["units"] if unit["name"] == "Elite Fire Lancer")
        self.assertEqual(fire_lancer["evolutionFamilyId"], elite_fire_lancer["evolutionFamilyId"])

    def test_different_combat_stats_are_not_merged(self):
        raw = {
            "units": [
                record(10, "Huskarl", 60, [{"class": 4, "amount": 10}]),
                record(11, "Huskarl", 60, [{"class": 4, "amount": 11}]),
                record(12, "Elite Pikeman", 65, [{"class": 27, "amount": 25}]),
                record(16, "Fire Lancer", 60),
                record(17, "Elite Fire Lancer", 80),
            ],
        }
        roster = module.build_roster(raw, self.tree_dir)
        self.assertEqual(roster["unitCount"], 5)
        pikemen = [unit for unit in roster["units"] if unit["name"] == "Pikeman"]
        self.assertEqual(len(pikemen), 2)

    def test_missing_tech_tree_dat_id_is_an_error(self):
        raw = {"units": [record(10, "Pikeman", 55)]}
        with self.assertRaisesRegex(ValueError, "missing from the raw DAT export"):
            module.build_roster(raw, self.tree_dir)

    def test_duplicate_raw_dat_unit_ids_are_rejected(self):
        raw = {"units": [record(10, "One", 10), record(10, "Duplicate", 10)]}
        with self.assertRaisesRegex(ValueError, "Duplicate unit ID"):
            module.build_roster(raw, self.tree_dir)


if __name__ == "__main__":
    unittest.main()
