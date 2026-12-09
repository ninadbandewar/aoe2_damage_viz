/**
 * Re-space D3 directed chord endpoints onto equal-sized unit arcs.
 *
 * Outgoing endpoints receive the first half of each unit's arc and are scaled
 * together, preserving their relative widths within that attacker's outgoing
 * matchups. Incoming endpoints receive the second half and are scaled together
 * within that defender's incoming matchups. This keeps every ring segment equal
 * while retaining direction and per-attacker width ratios.
 */
export function equalizeDirectedChordLayout(chords, unitCount, padAngle = 0.003) {
  if (!Number.isInteger(unitCount) || unitCount < 1) {
    return { groups: [], chords: [] };
  }

  const tau = Math.PI * 2;
  const groupSpan = Math.max(0, (tau - unitCount * padAngle) / unitCount);
  const startAt = -Math.PI / 2;
  const groups = Array.from({ length: unitCount }, (_, index) => {
    const startAngle = startAt + index * (groupSpan + padAngle);
    return {
      index,
      startAngle,
      endAngle: startAngle + groupSpan,
      value: 1,
    };
  });

  const sourceRanges = Array.from({ length: unitCount }, () => ({ min: Infinity, max: -Infinity }));
  const targetRanges = Array.from({ length: unitCount }, () => ({ min: Infinity, max: -Infinity }));

  for (const chord of chords) {
    const source = chord.source;
    const target = chord.target;
    const sourceRange = sourceRanges[source.index];
    const targetRange = targetRanges[target.index];
    sourceRange.min = Math.min(sourceRange.min, source.startAngle);
    sourceRange.max = Math.max(sourceRange.max, source.endAngle);
    targetRange.min = Math.min(targetRange.min, target.startAngle);
    targetRange.max = Math.max(targetRange.max, target.endAngle);
  }

  function mapEndpoint(endpoint, range, index, laneStart, laneEnd) {
    const group = groups[index];
    const oldSpan = range.max - range.min;
    if (!Number.isFinite(oldSpan) || oldSpan <= 0) {
      const angle = group.startAngle + groupSpan * ((laneStart + laneEnd) / 2);
      return { ...endpoint, startAngle: angle, endAngle: angle };
    }
    const laneStartAngle = group.startAngle + groupSpan * laneStart;
    const laneSpan = groupSpan * (laneEnd - laneStart);
    const scale = laneSpan / oldSpan;
    return {
      ...endpoint,
      startAngle: laneStartAngle + (endpoint.startAngle - range.min) * scale,
      endAngle: laneStartAngle + (endpoint.endAngle - range.min) * scale,
    };
  }

  const remappedChords = chords.map((chord) => ({
    ...chord,
    source: mapEndpoint(chord.source, sourceRanges[chord.source.index], chord.source.index, 0.035, 0.465),
    target: mapEndpoint(chord.target, targetRanges[chord.target.index], chord.target.index, 0.535, 0.965),
  }));

  return { groups, chords: remappedChords };
}
