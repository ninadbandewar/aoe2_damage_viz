import { calculateDamage } from './damage.js';

/**
 * Convert DAT unit forms into visible evolution lines. Each form remains a
 * complete unit record; this only groups the visual diagram nodes.
 */
export function buildEvolutionFamilies(units = []) {
  const grouped = new Map();
  for (const unit of units) {
    const familyId = String(unit.evolutionFamilyId ?? unit.id);
    if (!grouped.has(familyId)) grouped.set(familyId, []);
    grouped.get(familyId).push(unit);
  }

  return [...grouped.entries()]
    .map(([id, forms]) => {
      const orderedForms = [...forms].sort((a, b) =>
        Number(a.evolutionOrder ?? 0) - Number(b.evolutionOrder ?? 0)
        || String(a.name).localeCompare(String(b.name))
        || Number(a.gameUnitId) - Number(b.gameUnitId),
      );
      const formIds = new Set(orderedForms.map((form) => String(form.id)));
      const civilizations = [...new Set(orderedForms.flatMap((form) => form.civilizations || []))].sort();
      return {
        id,
        name: orderedForms[0]?.evolutionFamilyName || orderedForms[0]?.name || 'Unknown unit line',
        forms: orderedForms,
        formIds,
        civilizations,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || Number(a.id) - Number(b.id));
}

/**
 * A family-to-family edge represents the strongest bonus-class matchup across
 * every available form pairing in the two evolution lines. Exact form IDs and
 * the full calculation are retained so a selected ribbon can be inspected.
 */
export function buildFamilyRelationshipMatrix(families = []) {
  const matrix = families.map(() => Array(families.length).fill(0));
  const details = new Map();

  for (let sourceIndex = 0; sourceIndex < families.length; sourceIndex += 1) {
    const sourceFamily = families[sourceIndex];
    for (let targetIndex = 0; targetIndex < families.length; targetIndex += 1) {
      if (sourceIndex === targetIndex) continue;
      const targetFamily = families[targetIndex];
      let best = null;

      for (const attacker of sourceFamily.forms) {
        for (const defender of targetFamily.forms) {
          const result = calculateDamage(attacker, defender);
          if (result.bonusDamage > 0 && (!best || result.bonusDamage > best.bonusDamage)) {
            best = { attacker, defender, result, bonusDamage: result.bonusDamage };
          }
        }
      }

      if (best) {
        matrix[sourceIndex][targetIndex] = best.bonusDamage;
        details.set(`${sourceFamily.id}->${targetFamily.id}`, {
          attacker: best.attacker,
          defender: best.defender,
          result: best.result,
          bonusDamage: best.bonusDamage,
        });
      }
    }
  }

  return { matrix, details };
}


/** Return the complete line-level network for the unsearched diagram. */
export function getFamilyGraphSlice(families = [], matrix = []) {
  const visibleIndices = families.map((_, index) => index);
  const visibleMatrix = visibleIndices.map((sourceIndex) =>
    visibleIndices.map((targetIndex) => matrix[sourceIndex]?.[targetIndex] || 0),
  );
  return { visibleIndices, matrix: visibleMatrix, focusIndex: -1 };
}

/**
 * Build a focused graph for one exact DAT form inside an evolution line.
 * The line remains one visual node, but only that selected form contributes
 * its incoming and outgoing relationships. Other neighbours never connect
 * to each other in this focused view.
 */
export function getFormGraphSlice(families = [], focusFamilyId = null, selectedForm = null) {
  const focusIndex = focusFamilyId == null
    ? -1
    : families.findIndex((family) => family.id === String(focusFamilyId));
  if (focusIndex < 0 || !selectedForm) {
    return { visibleIndices: [], matrix: [], focusIndex: -1, details: new Map() };
  }

  const matrix = families.map(() => Array(families.length).fill(0));
  const details = new Map();
  const focusFamily = families[focusIndex];

  for (let index = 0; index < families.length; index += 1) {
    if (index === focusIndex) continue;
    const family = families[index];
    let bestOutgoing = null;
    let bestIncoming = null;

    for (const form of family.forms) {
      const outgoingResult = calculateDamage(selectedForm, form);
      if (outgoingResult.bonusDamage > 0 && (!bestOutgoing || outgoingResult.bonusDamage > bestOutgoing.bonusDamage)) {
        bestOutgoing = { attacker: selectedForm, defender: form, result: outgoingResult, bonusDamage: outgoingResult.bonusDamage };
      }

      const incomingResult = calculateDamage(form, selectedForm);
      if (incomingResult.bonusDamage > 0 && (!bestIncoming || incomingResult.bonusDamage > bestIncoming.bonusDamage)) {
        bestIncoming = { attacker: form, defender: selectedForm, result: incomingResult, bonusDamage: incomingResult.bonusDamage };
      }
    }

    if (bestOutgoing) {
      matrix[focusIndex][index] = bestOutgoing.bonusDamage;
      details.set(`${focusFamily.id}->${family.id}`, bestOutgoing);
    }
    if (bestIncoming) {
      matrix[index][focusIndex] = bestIncoming.bonusDamage;
      details.set(`${family.id}->${focusFamily.id}`, bestIncoming);
    }
  }

  const visibleIndices = families.flatMap((_, index) => {
    if (index === focusIndex) return [index];
    return matrix[focusIndex][index] > 0 || matrix[index][focusIndex] > 0 ? [index] : [];
  });
  const visibleMatrix = visibleIndices.map((sourceIndex) =>
    visibleIndices.map((targetIndex) => matrix[sourceIndex][targetIndex] || 0),
  );
  return {
    visibleIndices,
    matrix: visibleMatrix,
    focusIndex: visibleIndices.indexOf(focusIndex),
    details,
  };
}

/** Match every individual form, but return its parent evolution family. */
export function rankEvolutionMatches(families = [], query = '') {
  const q = String(query).trim().toLowerCase();
  if (!q) return [];

  const matches = [];
  for (const family of families) {
    for (const form of family.forms) {
      const aliases = form.sourceUnitIds || [form.gameUnitId];
      const searchable = [form.name, form.displayName, form.debugName]
        .filter(Boolean)
        .map((value) => String(value).toLowerCase());
      const idMatch = aliases.some((id) => String(id).includes(q));
      if (!idMatch && !searchable.some((value) => value.includes(q))) continue;
      const bestName = searchable.find((value) => value === q);
      const startsWith = searchable.some((value) => value.startsWith(q));
      matches.push({ family, form, rank: bestName ? 0 : startsWith ? 1 : 2 });
    }
  }
  return matches.sort((a, b) =>
    a.rank - b.rank
    || a.family.name.localeCompare(b.family.name)
    || Number(a.form.evolutionOrder ?? 0) - Number(b.form.evolutionOrder ?? 0)
    || Number(a.form.gameUnitId) - Number(b.form.gameUnitId),
  );
}

/** Exact-form relationships shown in the inspector for the selected form. */
export function buildFormRelationships(selectedForm, selectedFamilyId, families) {
  if (!selectedForm) return { outgoing: [], incoming: [] };
  const outgoing = [];
  const incoming = [];

  for (const family of families) {
    if (family.id === String(selectedFamilyId)) continue;

    let bestOutgoing = null;
    let bestIncoming = null;
    for (const form of family.forms) {
      const outgoingResult = calculateDamage(selectedForm, form);
      if (outgoingResult.bonusDamage > 0 && (!bestOutgoing || outgoingResult.bonusDamage > bestOutgoing.damage)) {
        bestOutgoing = {
          family,
          unit: form,
          damage: outgoingResult.bonusDamage,
          attacker: selectedForm.id,
          defender: form.id,
        };
      }

      const incomingResult = calculateDamage(form, selectedForm);
      if (incomingResult.bonusDamage > 0 && (!bestIncoming || incomingResult.bonusDamage > bestIncoming.damage)) {
        bestIncoming = {
          family,
          unit: form,
          damage: incomingResult.bonusDamage,
          attacker: form.id,
          defender: selectedForm.id,
        };
      }
    }
    if (bestOutgoing) outgoing.push(bestOutgoing);
    if (bestIncoming) incoming.push(bestIncoming);
  }

  const order = (a, b) => b.damage - a.damage || a.family.name.localeCompare(b.family.name);
  outgoing.sort(order);
  incoming.sort(order);
  return { outgoing, incoming };
}

/**
 * Full form-by-form damage matrix for two evolution lines. Rows are attacker
 * forms and columns are defender forms; every cell keeps its own DAT result.
 */
export function buildFamilyDamageGrid(attackerFamily, defenderFamily) {
  if (!attackerFamily || !defenderFamily) {
    return { attackerFamily, defenderFamily, cells: [], best: null, maxBonusDamage: 0 };
  }

  const cells = attackerFamily.forms.map((attacker) =>
    defenderFamily.forms.map((defender) => {
      const result = calculateDamage(attacker, defender);
      return { attacker, defender, result };
    }),
  );
  const flat = cells.flat();
  const best = [...flat].sort((a, b) =>
    b.result.bonusDamage - a.result.bonusDamage
    || b.result.finalDamage - a.result.finalDamage
    || Number(a.attacker.gameUnitId) - Number(b.attacker.gameUnitId)
    || Number(a.defender.gameUnitId) - Number(b.defender.gameUnitId),
  )[0] || null;
  return {
    attackerFamily,
    defenderFamily,
    cells,
    best,
    maxBonusDamage: Math.max(0, ...flat.map((cell) => cell.result.bonusDamage)),
  };
}

/**
 * Relationships for an evolution line, retaining all form pairings. The
 * compact preview uses the currently selected form; expanding an item reveals
 * the complete attacker-form × defender-form matrix.
 */
export function buildFamilyRelationshipLists(selectedFamily, selectedForm, families = []) {
  if (!selectedFamily) return { outgoing: [], incoming: [] };
  const outgoing = [];
  const incoming = [];
  const currentForm = selectedForm || selectedFamily.forms[0];

  for (const family of families) {
    if (family.id === selectedFamily.id) continue;

    // The visible relationship lists represent the exact selected form. A line
    // is included only when at least one of its forms has positive bonus damage
    // against that selected form. The expandable matrix still compares every
    // form on both sides for the included line.
    const outgoingPreview = family.forms.map((defender) => ({
      attacker: currentForm,
      defender,
      result: calculateDamage(currentForm, defender),
    }));
    const outgoingPreviewBest = [...outgoingPreview]
      .filter((item) => item.result.bonusDamage > 0)
      .sort((a, b) => b.result.bonusDamage - a.result.bonusDamage || b.result.finalDamage - a.result.finalDamage)[0] || null;
    if (outgoingPreviewBest) {
      outgoing.push({
        family,
        grid: buildFamilyDamageGrid(selectedFamily, family),
        preview: outgoingPreview,
        previewBest: outgoingPreviewBest,
        previewMaxBonusDamage: outgoingPreviewBest.result.bonusDamage,
      });
    }

    const incomingPreview = family.forms.map((attacker) => ({
      attacker,
      defender: currentForm,
      result: calculateDamage(attacker, currentForm),
    }));
    const incomingPreviewBest = [...incomingPreview]
      .filter((item) => item.result.bonusDamage > 0)
      .sort((a, b) => b.result.bonusDamage - a.result.bonusDamage || b.result.finalDamage - a.result.finalDamage)[0] || null;
    if (incomingPreviewBest) {
      incoming.push({
        family,
        grid: buildFamilyDamageGrid(family, selectedFamily),
        preview: incomingPreview,
        previewBest: incomingPreviewBest,
        previewMaxBonusDamage: incomingPreviewBest.result.bonusDamage,
      });
    }
  }

  const order = (a, b) =>
    b.previewMaxBonusDamage - a.previewMaxBonusDamage
    || a.family.name.localeCompare(b.family.name);
  outgoing.sort(order);
  incoming.sort(order);
  return { outgoing, incoming };
}
