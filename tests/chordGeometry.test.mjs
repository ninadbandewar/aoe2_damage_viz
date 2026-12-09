import test from 'node:test';
import assert from 'node:assert/strict';
import { equalizeDirectedChordLayout } from '../src/chordGeometry.js';
import data from '../public/data/units.json' with { type: 'json' };
import {
  buildEvolutionFamilies,
  buildFamilyRelationshipMatrix,
  getFamilyGraphSlice,
  getFormGraphSlice,
  rankEvolutionMatches,
  buildFamilyDamageGrid,
  buildFamilyRelationshipLists,
} from '../src/evolution.js';

function makeRawChords(matrix) {
  const size = matrix.length;
  const outgoingTotals = matrix.map((row) => row.reduce((sum, value) => sum + Math.max(0, value), 0));
  const incomingTotals = matrix.map((_, targetIndex) =>
    matrix.reduce((sum, row) => sum + Math.max(0, row[targetIndex]), 0),
  );
  const sourceOffsets = Array(size).fill(0);
  const targetOffsets = Array(size).fill(0);
  const rawChords = [];

  for (let sourceIndex = 0; sourceIndex < size; sourceIndex += 1) {
    for (let targetIndex = 0; targetIndex < size; targetIndex += 1) {
      const value = matrix[sourceIndex][targetIndex];
      if (sourceIndex === targetIndex || value <= 0) continue;
      const sourceWidth = outgoingTotals[sourceIndex] ? value / outgoingTotals[sourceIndex] : 0;
      const targetWidth = incomingTotals[targetIndex] ? value / incomingTotals[targetIndex] : 0;
      const sourceStart = sourceOffsets[sourceIndex];
      const targetStart = targetOffsets[targetIndex];
      rawChords.push({
        source: { index: sourceIndex, startAngle: sourceStart, endAngle: sourceStart + sourceWidth },
        target: { index: targetIndex, startAngle: targetStart, endAngle: targetStart + targetWidth },
      });
      sourceOffsets[sourceIndex] += sourceWidth;
      targetOffsets[targetIndex] += targetWidth;
    }
  }
  return rawChords;
}

test('equal segments have identical angular spans', () => {
  const result = equalizeDirectedChordLayout([], 4, 0.01);
  assert.equal(result.groups.length, 4);
  const spans = result.groups.map((group) => group.endAngle - group.startAngle);
  for (const span of spans) assert.ok(Math.abs(span - spans[0]) < 1e-12);
});

test('outgoing ribbon width ratios are preserved within each attacker', () => {
  const chords = [
    { source: { index: 0, startAngle: 0, endAngle: 0.2 }, target: { index: 1, startAngle: 2, endAngle: 2.2 } },
    { source: { index: 0, startAngle: 0.2, endAngle: 0.6 }, target: { index: 2, startAngle: 4, endAngle: 4.2 } },
  ];
  const result = equalizeDirectedChordLayout(chords, 3, 0.01);
  const widths = result.chords.map((chord) => chord.source.endAngle - chord.source.startAngle);
  assert.ok(Math.abs(widths[1] / widths[0] - 2) < 1e-12);
});

test('incoming ribbons use a separate target lane and preserve relative widths', () => {
  const chords = [
    { source: { index: 0, startAngle: 0, endAngle: 0.2 }, target: { index: 2, startAngle: 4, endAngle: 4.2 } },
    { source: { index: 1, startAngle: 2, endAngle: 2.2 }, target: { index: 2, startAngle: 4.2, endAngle: 4.6 } },
  ];
  const result = equalizeDirectedChordLayout(chords, 3, 0.01);
  const targetWidths = result.chords.map((chord) => chord.target.endAngle - chord.target.startAngle);
  assert.ok(Math.abs(targetWidths[1] / targetWidths[0] - 2) < 1e-12);
  for (const chord of result.chords) {
    const sourceGroup = result.groups[chord.source.index];
    const targetGroup = result.groups[chord.target.index];
    assert.ok(chord.source.startAngle >= sourceGroup.startAngle);
    assert.ok(chord.source.endAngle <= sourceGroup.endAngle);
    assert.ok(chord.target.startAngle >= targetGroup.startAngle);
    assert.ok(chord.target.endAngle <= targetGroup.endAngle);
  }
});

test('the full evolution network uses equal arcs and retains every positive line-to-line ribbon', () => {
  const families = buildEvolutionFamilies(data.units);
  const { matrix, details } = buildFamilyRelationshipMatrix(families);
  const rawChords = makeRawChords(matrix);
  const result = equalizeDirectedChordLayout(rawChords, families.length, 0.004);
  assert.equal(families.length, 121);
  assert.equal(result.groups.length, 121);
  assert.equal(result.chords.length, 1745);
  assert.equal(details.size, 1745);

  const firstSpan = result.groups[0].endAngle - result.groups[0].startAngle;
  for (const group of result.groups) {
    assert.ok(Math.abs((group.endAngle - group.startAngle) - firstSpan) < 1e-12);
  }
  for (const chord of result.chords) {
    const sourceGroup = result.groups[chord.source.index];
    const targetGroup = result.groups[chord.target.index];
    assert.ok(chord.source.startAngle >= sourceGroup.startAngle - 1e-12);
    assert.ok(chord.source.endAngle <= sourceGroup.endAngle + 1e-12);
    assert.ok(chord.target.startAngle >= targetGroup.startAngle - 1e-12);
    assert.ok(chord.target.endAngle <= targetGroup.endAngle + 1e-12);
  }
});

test('unsearched evolution graph slice retains the complete family network', () => {
  const families = buildEvolutionFamilies(data.units);
  const { matrix } = buildFamilyRelationshipMatrix(families);
  const slice = getFamilyGraphSlice(families, matrix);
  assert.equal(slice.visibleIndices.length, 121);
  assert.equal(slice.matrix.flat().filter((value) => value > 0).length, 1745);
  assert.equal(slice.focusIndex, -1);
});


test('focused search uses the exact searched form while keeping one evolution-line segment', () => {
  const families = buildEvolutionFamilies(data.units);
  const [eliteMatch] = rankEvolutionMatches(families, 'Elite Camel Archer');
  const [baseMatch] = rankEvolutionMatches(families, 'Camel Archer');
  const eliteSlice = getFormGraphSlice(families, eliteMatch.family.id, eliteMatch.form);
  const baseSlice = getFormGraphSlice(families, baseMatch.family.id, baseMatch.form);

  assert.equal(eliteMatch.family.id, baseMatch.family.id);
  assert.equal(eliteMatch.family.name, 'Camel Archer');
  assert.equal(eliteMatch.form.name, 'Elite Camel Archer');
  assert.ok(eliteSlice.visibleIndices.length > 1);

  const eliteEdges = [...eliteSlice.details.values()];
  assert.ok(eliteEdges.length > 0);
  for (const edge of eliteEdges) {
    assert.ok(edge.attacker.id === eliteMatch.form.id || edge.defender.id === eliteMatch.form.id);
  }
  for (let row = 0; row < eliteSlice.matrix.length; row += 1) {
    for (let column = 0; column < eliteSlice.matrix.length; column += 1) {
      if (eliteSlice.matrix[row][column] > 0) {
        assert.ok(row === eliteSlice.focusIndex || column === eliteSlice.focusIndex);
      }
    }
  }
  const eliteSignature = eliteEdges.map((edge) => `${edge.attacker.id}->${edge.defender.id}:${edge.bonusDamage}`).sort().join('|');
  const baseSignature = [...baseSlice.details.values()].map((edge) => `${edge.attacker.id}->${edge.defender.id}:${edge.bonusDamage}`).sort().join('|');
  assert.notEqual(eliteSignature, baseSignature,
    'base and elite forms should retain their own form-specific damage values');
});


test('RegionalUnit upgrades are grouped with their base forms', () => {
  const families = buildEvolutionFamilies(data.units);
  for (const baseName of ['Fire Lancer', 'Mounted Crossbowman']) {
    const family = families.find((entry) => entry.name === baseName);
    assert.ok(family, `${baseName} family should exist`);
    assert.equal(family.forms.length, 2);
    assert.ok(family.forms.some((form) => /Elite|Heavy/.test(form.name)));
  }
});

test('form comparison grid preserves separate attacker and defender upgrade values', () => {
  const families = buildEvolutionFamilies(data.units);
  const hussite = families.find((family) => family.name === 'Hussite Wagon');
  const halberdier = families.find((family) => family.name === 'Spearman');
  assert.equal(hussite.forms.length, 2);
  assert.equal(halberdier.forms.length, 3);
  const grid = buildFamilyDamageGrid(halberdier, hussite);
  assert.equal(grid.cells.length, 3);
  assert.equal(grid.cells[0].length, 2);
  assert.deepEqual(grid.cells[0].map((cell) => cell.defender.name), ['Hussite Wagon', 'Elite Hussite Wagon']);
});

test('relationship lists retain all form pairings for both outgoing and incoming directions', () => {
  const families = buildEvolutionFamilies(data.units);
  const spearman = families.find((family) => family.name === 'Spearman');
  const lists = buildFamilyRelationshipLists(spearman, spearman.forms[0], families);
  const ballista = lists.outgoing.find((row) => row.family.name === 'Ballista Elephant');
  assert.ok(ballista);
  assert.equal(ballista.grid.cells.length, spearman.forms.length);
  assert.equal(ballista.grid.cells[0].length, ballista.family.forms.length);
  assert.ok(lists.incoming.every((row) => row.grid.attackerFamily.id === row.family.id));
});

test('relationship previews are exact-form specific and show normal versus elite values separately', () => {
  const families = buildEvolutionFamilies(data.units);
  const spearman = families.find((family) => family.name === 'Spearman');
  const cataphract = families.find((family) => family.name === 'Cataphract');
  const lists = buildFamilyRelationshipLists(spearman, spearman.forms[0], families);
  const incoming = lists.incoming.find((row) => row.family.id === cataphract.id);

  assert.ok(incoming, 'Cataphract line should appear for the selected Spearman form');
  assert.deepEqual(incoming.preview.map((entry) => entry.attacker.name), ['Cataphract', 'Elite Cataphract']);
  assert.deepEqual(incoming.preview.map((entry) => entry.result.bonusDamage), [10, 15]);
  assert.equal(incoming.previewBest.attacker.name, 'Elite Cataphract');
  assert.equal(incoming.previewBest.result.bonusDamage, 15);
  assert.ok(lists.incoming.every((row) => row.preview.some((entry) => entry.result.bonusDamage > 0)));
});

test('long evolution lines keep every form available in the attacker-by-defender matrix', () => {
  const families = buildEvolutionFamilies(data.units);
  const militia = families.find((family) => family.name === 'Militia');
  const eagle = families.find((family) => family.name === 'Eagle Scout');
  const champi = families.find((family) => family.name === 'Champi Scout');

  assert.equal(militia.forms.length, 6);
  assert.equal(eagle.forms.length, 3);
  assert.equal(champi.forms.length, 4);

  for (const defenderFamily of [militia, eagle, champi]) {
    const grid = buildFamilyDamageGrid(militia, defenderFamily);
    assert.equal(grid.cells.length, militia.forms.length);
    assert.ok(grid.cells.every((row) => row.length === defenderFamily.forms.length));
  }
});
