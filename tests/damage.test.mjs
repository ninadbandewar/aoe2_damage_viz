import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateClassContribution, calculateDamage, BASE_ATTACK_CLASSES } from '../src/damage.js';
import data from '../public/data/units.json' with { type: 'json' };

const unit = (id) => data.units.find((entry) => entry.id === String(id));
const halberdier = unit(359);
const warElephant = unit(239);

test('real DAT matchup: Halberdier to War Elephant is 65 damage', () => {
  const result = calculateDamage(halberdier, warElephant);
  assert.equal(result.baseDamage, 5);
  assert.equal(result.bonusDamage, 60);
  assert.equal(result.finalDamage, 65);
  assert.equal(result.rows.find((row) => row.class === 5).contribution, 28);
  assert.equal(result.rows.find((row) => row.class === 8).contribution, 32);
});

test('reverse matchup includes the DAT negative attack modifier', () => {
  const result = calculateDamage(warElephant, halberdier);
  assert.equal(result.baseDamage, 15);
  assert.equal(result.bonusDamage, -3);
  assert.equal(result.finalDamage, 12);
  assert.equal(result.rows.find((row) => row.class === 39).contribution, -3);
});

test('missing armour class falls back to the defender actual DAT base armour', () => {
  const attacker = { id: 'a', attacks: [{ class: 5, amount: 7 }] };
  const defender = { id: 'b', baseArmor: 10000, armours: [] };
  const result = calculateDamage(attacker, defender);
  assert.equal(result.rows[0].armour, 10000);
  assert.equal(result.rows[0].armourSource, 'DAT base armour fallback');
  assert.equal(result.finalDamage, 1);
});

test('missing DAT base armour is an error rather than silently hardcoding 10000', () => {
  assert.throws(
    () => calculateDamage({ id: 'a', attacks: [{ class: 5, amount: 7 }] }, { id: 'b', armours: [] }),
    /missing its DAT baseArmor value/,
  );
});

test('negative attack can reduce total damage', () => {
  assert.equal(calculateClassContribution(-3, 0), -3);
  const result = calculateDamage(
    { id: 'a', attacks: [{ class: 39, amount: -3 }, { class: 4, amount: 10 }] },
    { id: 'b', baseArmor: 10000, armours: [{ class: 4, amount: 0 }] },
  );
  assert.equal(result.baseDamage, 10);
  assert.equal(result.bonusDamage, -3);
  assert.equal(result.finalDamage, 7);
});

test('negative armour can turn a zero attack entry into positive damage', () => {
  assert.equal(calculateClassContribution(0, -4), 4);
});

test('special base attack classes are separated from bonus-class damage', () => {
  assert.deepEqual([...BASE_ATTACK_CLASSES].sort((a, b) => a - b), [3, 4, 31, 33]);
  const result = calculateDamage(
    { id: 'a', attacks: [{ class: 31, amount: 5 }, { class: 33, amount: 2 }, { class: 5, amount: 3 }] },
    { id: 'b', baseArmor: 0, armours: [] },
  );
  assert.equal(result.baseDamage, 7);
  assert.equal(result.bonusDamage, 3);
  assert.equal(result.finalDamage, 10);
});

test('civilization-tree roster retains individual forms but groups them into evolution lines', () => {
  assert.equal(data.datasetStatus, 'standard-civilization-unit-roster');
  assert.equal(data.gameDataVersion, 'VER 8.9');
  assert.equal(data.civilizationCount, 56);
  assert.deepEqual(data.excludedCivilizations, ['SPARTANS', 'THRACIANS']);
  assert.equal(data.unitCount, 236);
  assert.equal(data.units.length, 236);
  const camelArcher = unit(1007);
  const eliteCamelArcher = unit(1009);
  assert.equal(camelArcher.name, 'Camel Archer');
  assert.equal(eliteCamelArcher.name, 'Elite Camel Archer');
  assert.notEqual(camelArcher.id, eliteCamelArcher.id);
  assert.equal(camelArcher.evolutionFamilyId, eliteCamelArcher.evolutionFamilyId);
  assert.equal(camelArcher.evolutionFamilyName, 'Camel Archer');
  assert.equal(data.categoryCounts.Structure, undefined);
});

test('exact duplicate standard units collapse while retaining source DAT IDs', () => {
  const pikemen = data.units.filter((entry) => entry.name === 'Pikeman');
  assert.equal(pikemen.length, 1);
  assert.equal(pikemen[0].id, '358');
  assert.deepEqual(pikemen[0].sourceUnitIds, [358, 1787]);
  assert.deepEqual(pikemen[0].alternateDatIds, [1787]);
  assert.equal(data.mergedDuplicateGroupCount, 12);
});
