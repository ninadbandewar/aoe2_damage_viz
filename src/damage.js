/**
 * AoE2 DE base DAT damage model.
 *
 * Per attack class (Update 81058+):
 *   contribution = max(min(0, attack), attack - armour)
 *
 * If the defender has no matching armour class, its DAT baseArmor is used.
 * Final unmodified hit damage is max(sum(contributions), 1).
 *
 * The atlas intentionally excludes runtime modifiers such as elevation,
 * bonus-damage resistance attributes, projectile behaviour, blast/trample,
 * civilization technologies, and researched upgrades.
 */
export const CLASS_NAMES = {
  0: 'Wonders',
  1: 'Infantry',
  2: 'Heavy warships / Turtle Ships',
  3: 'Base pierce',
  4: 'Base melee',
  5: 'War elephants',
  6: 'Villagers',
  8: 'Cavalry',
  11: 'All buildings (except ports)',
  13: 'Stone defense',
  14: 'Predator animals',
  15: 'Archers',
  16: 'Ships & saboteurs',
  17: 'Rams, trebuchets & siege towers',
  18: 'Trees',
  19: 'Unique units',
  20: 'Siege weapons',
  21: 'Standard buildings',
  22: 'Walls & gates',
  23: 'Gunpowder units',
  24: 'Boars / hunted animals',
  25: 'Monks',
  26: 'Castles',
  27: 'Spearmen',
  28: 'Cavalry archers',
  29: 'Eagle / shock infantry',
  30: 'Camels',
  31: 'Special melee (Leitis; obsolete class)',
  32: 'Condottieri',
  33: 'Special pierce (secondary projectile)',
  34: 'Fishing ships',
  35: 'Mamelukes',
  36: 'Heroes & kings',
  37: 'Heavy siege (Hussite wagons / Ballista Elephants)',
  38: 'Skirmisher armour class',
  39: 'Camel / Shotel / Royal Heirs class',
  40: 'Houses',
  41: 'Fire ships',
  60: 'Long-range warships',
};

// Classes that contribute to ordinary/special base damage, not bonus damage.
// Classes 31 and 33 are special base-damage classes in the game formula.
export const BASE_ATTACK_CLASSES = new Set([3, 4, 31, 33]);

const toMap = (pairs = []) => new Map(
  (Array.isArray(pairs) ? pairs : []).map(({ class: classId, amount }) => [Number(classId), Number(amount)]),
);

export function calculateClassContribution(attack, armour) {
  const attackValue = Number(attack) || 0;
  const armourValue = Number(armour) || 0;
  return Math.max(Math.min(0, attackValue), attackValue - armourValue);
}

export function calculateDamage(attacker, defender) {
  const defenderArmour = toMap(defender?.armours);
  const attackRows = (Array.isArray(attacker?.attacks) ? attacker.attacks : []).map(({ class: classId, amount }) => {
    const classNumber = Number(classId);
    const attack = Number(amount) || 0;
    const hasMatchingArmour = defenderArmour.has(classNumber);
    if (!hasMatchingArmour && !Number.isFinite(Number(defender?.baseArmor))) {
      throw new Error(`Defender ${defender?.name || defender?.id || '(unknown)'} is missing its DAT baseArmor value for attack class ${classNumber}.`);
    }
    const armour = hasMatchingArmour
      ? defenderArmour.get(classNumber)
      : Number(defender.baseArmor);
    const raw = attack - armour;
    const contribution = calculateClassContribution(attack, armour);
    const isBase = BASE_ATTACK_CLASSES.has(classNumber);
    return {
      class: classNumber,
      name: CLASS_NAMES[classNumber] || `Unmapped class ${classNumber}`,
      attack,
      armour,
      armourSource: hasMatchingArmour ? 'Matching armour class' : 'DAT base armour fallback',
      raw,
      contribution,
      isBase,
    };
  });

  const baseDamage = attackRows.filter((row) => row.isBase).reduce((sum, row) => sum + row.contribution, 0);
  const bonusDamage = attackRows.filter((row) => !row.isBase).reduce((sum, row) => sum + row.contribution, 0);
  const calculatedDamage = attackRows.reduce((sum, row) => sum + row.contribution, 0);
  const finalDamage = Math.max(calculatedDamage, 1);

  return {
    attackerId: attacker?.id,
    defenderId: defender?.id,
    baseDamage,
    bonusDamage,
    calculatedDamage,
    finalDamage,
    rows: attackRows,
  };
}

export function buildRelationshipMatrix(units) {
  const calculations = new Map();
  const matrix = units.map((attacker, i) => units.map((defender, j) => {
    if (i === j) return 0;
    const result = calculateDamage(attacker, defender);
    calculations.set(`${attacker.id}->${defender.id}`, result);
    // Ribbons encode net bonus-class damage only; negative class modifiers
    // remain visible in the matchup calculation, but cannot create a ribbon.
    return Math.max(result.bonusDamage, 0);
  }));
  return { matrix, calculations };
}

export function getClassRows(pairs = []) {
  return [...(Array.isArray(pairs) ? pairs : [])]
    .map(({ class: classId, amount }) => ({
      class: Number(classId),
      name: CLASS_NAMES[Number(classId)] || `Unmapped class ${classId}`,
      amount: Number(amount),
    }))
    .sort((a, b) => a.class - b.class);
}
