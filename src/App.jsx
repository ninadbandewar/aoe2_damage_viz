import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { equalizeDirectedChordLayout } from './chordGeometry.js';
import { calculateDamage, getClassRows } from './damage.js';
import {
  buildEvolutionFamilies,
  buildFamilyDamageGrid,
  buildFamilyRelationshipMatrix,
  buildFamilyRelationshipLists,
  buildFormRelationships,
  getFamilyGraphSlice,
  getFormGraphSlice,
  rankEvolutionMatches,
} from './evolution.js';

const DATA_URL = `${import.meta.env.BASE_URL}data/units.json`;
const DEFAULT_ATTACKER_ID = '359'; // Halberdier
const DEFAULT_DEFENDER_ID = '239'; // War Elephant
const PASTEL_PALETTE = [
  '#F3B7A6', '#F4D28C', '#B8D7C7', '#AFCBE6', '#C9BCE9',
  '#EAB8D0', '#B7DDE0', '#D7DEA9', '#E9C4A5', '#C5D0E5',
  '#D7B7A8', '#B7D2BE', '#E8C4D7', '#C3D7ED', '#E6D79B',
  '#C8C2E3', '#E4BCA8', '#B5D9D0', '#D9C5EC', '#D9DDB8',
];

const labelFor = (unit) => unit?.displayName || unit?.name || 'Unknown form';
const lineLabel = (family) => family?.name || 'Unknown unit line';
const signed = (value) => (value > 0 ? `+${value}` : String(value));

function ChartEmptyState({ children }) {
  return <div className="chart-empty" role="status">{children}</div>;
}

function ChordDiagram({ families, matrix, details, focusFamilyId, focusForm, onSelectFamily, onOpenMatchup }) {
  const svgRef = useRef(null);

  useEffect(() => {
    const svgNode = svgRef.current;
    if (!svgNode) return;

    const graphSlice = focusFamilyId
      ? getFormGraphSlice(families, focusFamilyId, focusForm)
      : getFamilyGraphSlice(families, matrix);
    const { visibleIndices, matrix: visibleMatrix } = graphSlice;
    const visibleDetails = focusFamilyId ? graphSlice.details : details;
    const visibleFamilies = visibleIndices.map((index) => families[index]);
    if (!visibleFamilies.length) return;

    // Side label lanes give every evolution segment a readable, clickable name.
    const sideCount = Math.ceil(visibleFamilies.length / 2);
    const rowGap = visibleFamilies.length > 90 ? 18 : visibleFamilies.length > 45 ? 20 : 24;
    const height = Math.max(760, Math.ceil(sideCount * rowGap) + 72);
    const width = 1680;
    const centerX = width / 2;
    const centerY = height / 2;
    const outerRadius = Math.min(420, centerY - 76);
    const innerRadius = outerRadius - 34;
    const root = d3.select(svgNode);
    root.selectAll('*').remove();
    root.attr('viewBox', `0 0 ${width} ${height}`);

    const padAngle = visibleFamilies.length > 24 ? 0.004 : 0.018;
    const chordLayout = d3.chordDirected()
      .padAngle(padAngle)
      .sortSubgroups(d3.descending)
      .sortChords(d3.descending);
    const chordData = chordLayout(visibleMatrix);
    const rawChords = Array.from(chordData).filter(
      (chord) => chord.source.index !== chord.target.index && chord.source.value > 0,
    );
    const { groups, chords } = equalizeDirectedChordLayout(rawChords, visibleFamilies.length, padAngle);

    const color = d3.scaleOrdinal(
      visibleFamilies.map((family) => family.id),
      visibleFamilies.map((_, index) => PASTEL_PALETTE[index % PASTEL_PALETTE.length]),
    );
    const groupArc = d3.arc().innerRadius(innerRadius).outerRadius(outerRadius);
    const ribbon = d3.ribbonArrow().radius(innerRadius - 1).headRadius(5);
    const g = root.append('g').attr('transform', `translate(${centerX},${centerY})`);

    g.append('circle')
      .attr('r', innerRadius - 14)
      .attr('fill', '#FAFAFA')
      .attr('stroke', '#D8D8D8')
      .attr('stroke-width', 1.2);

    const ribbonLayer = g.append('g').attr('class', 'ribbons');
    ribbonLayer.selectAll('path')
      .data(chords)
      .join('path')
      .attr('d', ribbon)
      .attr('fill', (chord) => color(visibleFamilies[chord.source.index].id))
      .attr('fill-opacity', focusFamilyId ? 0.78 : 0.48)
      .attr('stroke', (chord) => d3.color(color(visibleFamilies[chord.source.index].id)).darker(0.82))
      .attr('stroke-opacity', focusFamilyId ? 0.76 : 0.52)
      .attr('stroke-width', 0.6)
      .attr('aria-hidden', 'true')
      .style('cursor', 'pointer')
      .on('click', (_, chord) => {
        const sourceFamily = visibleFamilies[chord.source.index];
        const targetFamily = visibleFamilies[chord.target.index];
        const matchup = visibleDetails.get(`${sourceFamily.id}->${targetFamily.id}`);
        if (matchup) onOpenMatchup(matchup);
      })
      .append('title')
      .text((chord) => {
        const sourceFamily = visibleFamilies[chord.source.index];
        const targetFamily = visibleFamilies[chord.target.index];
        const matchup = visibleDetails.get(`${sourceFamily.id}->${targetFamily.id}`);
        if (!matchup) return `${sourceFamily.name} → ${targetFamily.name}`;
        return `${sourceFamily.name} → ${targetFamily.name}\n${labelFor(matchup.attacker)} → ${labelFor(matchup.defender)}\n${matchup.result?.finalDamage ?? matchup.bonusDamage} damage per hit`;
      });

    const unitGroups = g.append('g').attr('class', 'unit-arcs').selectAll('g').data(groups).join('g');
    unitGroups.append('path')
      .attr('d', groupArc)
      .attr('fill', (group) => color(visibleFamilies[group.index].id))
      .attr('stroke', '#383838')
      .attr('stroke-width', (group) => visibleFamilies[group.index].id === focusFamilyId ? 3 : 1.4)
      .attr('stroke-opacity', 0.95)
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('aria-label', (group) => {
        const family = visibleFamilies[group.index];
        return `Select ${lineLabel(family)}. Forms: ${family.forms.map(labelFor).join(', ')}.`;
      })
      .attr('aria-pressed', (group) => visibleFamilies[group.index].id === focusFamilyId ? 'true' : 'false')
      .style('cursor', 'pointer')
      .on('click', (_, group) => onSelectFamily(visibleFamilies[group.index]))
      .on('keydown', (event, group) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelectFamily(visibleFamilies[group.index]);
        }
      })
      .append('title')
      .text((group) => {
        const family = visibleFamilies[group.index];
        return `${lineLabel(family)} · ${family.forms.map(labelFor).join(', ')}`;
      });

    // Give each segment an external label. Leader lines connect every label to
    // its segment; labels themselves are keyboard and pointer controls.
    const labelEntries = groups.map((group) => {
      const angle = (group.startAngle + group.endAngle) / 2 - Math.PI / 2;
      const x = centerX + Math.cos(angle) * (outerRadius + 5);
      const y = centerY + Math.sin(angle) * (outerRadius + 5);
      return {
        group,
        family: visibleFamilies[group.index],
        side: Math.cos(angle) >= 0 ? 'right' : 'left',
        anchorX: x,
        anchorY: y,
      };
    });
    const laneTop = 24;
    const laneBottom = height - 24;
    const labelsBySide = {
      left: labelEntries.filter((entry) => entry.side === 'left').sort((a, b) => a.anchorY - b.anchorY),
      right: labelEntries.filter((entry) => entry.side === 'right').sort((a, b) => a.anchorY - b.anchorY),
    };
    const labelRows = [];
    for (const side of ['left', 'right']) {
      const entries = labelsBySide[side];
      entries.forEach((entry, index) => {
        const labelY = entries.length <= 1
          ? centerY
          : laneTop + (index * (laneBottom - laneTop)) / (entries.length - 1);
        labelRows.push({
          ...entry,
          labelY,
          labelX: side === 'right' ? width - 18 : 18,
          anchor: side === 'right' ? 'end' : 'start',
          elbowX: side === 'right' ? centerX + outerRadius + 18 : centerX - outerRadius - 18,
        });
      });
    }

    root.append('g').attr('class', 'unit-label-leaders')
      .selectAll('path')
      .data(labelRows)
      .join('path')
      .attr('d', (entry) => {
        const endX = entry.side === 'right' ? entry.labelX - 5 : entry.labelX + 5;
        return `M${entry.anchorX},${entry.anchorY} C${entry.elbowX},${entry.anchorY} ${entry.elbowX},${entry.labelY} ${endX},${entry.labelY}`;
      })
      .attr('fill', 'none')
      .attr('stroke', '#B9B9B9')
      .attr('stroke-width', 0.75)
      .attr('stroke-opacity', 0.74)
      .attr('pointer-events', 'none');

    root.append('g').attr('class', 'unit-labels')
      .selectAll('text')
      .data(labelRows)
      .join('text')
      .attr('class', 'unit-name-label')
      .attr('x', (entry) => entry.labelX)
      .attr('y', (entry) => entry.labelY)
      .attr('dy', '0.34em')
      .attr('text-anchor', (entry) => entry.anchor)
      .attr('font-size', Math.max(11, Math.min(14, rowGap * 0.72)))
      .attr('font-weight', (entry) => entry.family.id === focusFamilyId ? 800 : 600)
      .attr('fill', '#171717')
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('aria-label', (entry) => `Select ${lineLabel(entry.family)}; ${entry.family.forms.length} forms`)
      .attr('aria-pressed', (entry) => entry.family.id === focusFamilyId ? 'true' : 'false')
      .style('cursor', 'pointer')
      .on('click', (_, entry) => onSelectFamily(entry.family))
      .on('keydown', (event, entry) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelectFamily(entry.family);
        }
      })
      .text((entry) => entry.family.name)
      .append('title')
      .text((entry) => `${entry.family.name}: ${entry.family.forms.map(labelFor).join(', ')}`);

    const focusedFamily = families.find((family) => family.id === focusFamilyId) || null;
    const ribbonCount = chords.length;
    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('y', -12)
      .attr('class', 'chart-center-kicker')
      .text(focusedFamily ? labelFor(focusForm).toUpperCase() : 'FULL EVOLUTION NETWORK');
    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('y', 16)
      .attr('class', 'chart-center-caption')
      .text(`${visibleFamilies.length.toLocaleString()} lines · ${ribbonCount.toLocaleString()} relationships`);
    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('y', 40)
      .attr('class', 'chart-center-hint')
      .text(focusedFamily ? 'incoming and outgoing matchups' : 'select any labelled evolution line');

    root.append('title').attr('id', 'diagram-svg-title').text('Age of Empires II evolution lines and directed bonus-damage relationships');
    root.append('desc').attr('id', 'diagram-svg-desc').text(
      focusedFamily
        ? `Only relationships into and out of ${labelFor(focusForm)} are shown. The visible segment represents the ${focusedFamily.name} evolution line.`
        : 'Every included evolution line and positive directed bonus-damage relationship is shown. All line segments are equal-sized and individually labelled.',
    );
    root.attr('aria-labelledby', 'diagram-svg-title diagram-svg-desc');
  }, [families, matrix, details, focusFamilyId, focusForm, onSelectFamily, onOpenMatchup]);

  if (!families.length) return <ChartEmptyState>No unit lines are available.</ChartEmptyState>;
  if (focusFamilyId && !families.some((family) => family.id === focusFamilyId)) {
    return <ChartEmptyState>No matching evolution line found. Try another unit name or DAT ID.</ChartEmptyState>;
  }
  return (
    <div className="chord-diagram-wrap">
      <svg
        ref={svgRef}
        className="chord-svg"
        role="group"
        aria-label="Interactive directed chord diagram with a labelled, keyboard-accessible segment for every evolution line."
      />
    </div>
  );
}

function SearchBox({ families, value, onChange, onChoose }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const options = useMemo(() => rankEvolutionMatches(families, value).slice(0, 10), [families, value]);
  const listboxId = 'unit-search-options';
  const activeOptionId = options[activeIndex]
    ? `${listboxId}-${options[activeIndex].family.id}-${options[activeIndex].form.id}`
    : undefined;

  useEffect(() => setActiveIndex(0), [value]);

  const choose = (match) => {
    onChoose(match);
    setOpen(false);
    inputRef.current?.focus();
  };

  return (
    <div className="search-wrap">
      <div className="search-field">
        <span className="search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          id="unit-search"
          role="combobox"
          aria-label="Search unit names or DAT IDs"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-expanded={open && options.length > 0}
          aria-activedescendant={open ? activeOptionId : undefined}
          value={value}
          onChange={(event) => { onChange(event.target.value); setOpen(true); }}
          onFocus={() => { if (value.trim()) setOpen(true); }}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { setOpen(false); return; }
            if (!options.length) return;
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActiveIndex((index) => open ? (index + 1) % options.length : 0);
              setOpen(true);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => open ? (index - 1 + options.length) % options.length : options.length - 1);
              setOpen(true);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              choose(options[activeIndex] || options[0]);
            }
          }}
          placeholder="Search units, evolution forms or DAT IDs"
        />
        {value && (
          <button
            type="button"
            className="clear-search"
            onClick={() => { onChange(''); setOpen(false); inputRef.current?.focus(); }}
            aria-label="Clear search and show the full network"
          >×</button>
        )}
      </div>
      <div
        className="suggestions"
        id={listboxId}
        role="listbox"
        aria-label="Matching unit forms"
        hidden={!open || options.length === 0}
      >
        {options.map((match, index) => (
          <button
            type="button"
            key={`${match.family.id}-${match.form.id}`}
            id={`${listboxId}-${match.family.id}-${match.form.id}`}
            role="option"
            aria-selected={index === activeIndex}
            tabIndex={-1}
            className={`suggestion ${index === activeIndex ? 'active' : ''}`}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActiveIndex(index)}
            onClick={() => choose(match)}
          >
            <span className="suggestion-main">
              <strong>{lineLabel(match.family)}</strong>
              <small>{labelFor(match.form)}</small>
            </span>
            <span className="suggestion-type">{match.family.forms.length} forms</span>
          </button>
        ))}
      </div>
      {open && value && options.length === 0 && <div className="suggestions no-results" role="status">No matching unit forms</div>}
    </div>
  );
}

function ClassTable({ title, pairs, emptyText }) {
  const rows = getClassRows(pairs);
  return (
    <section className="stat-section" aria-label={title}>
      <div className="section-heading"><h3>{title}</h3><span className="count-text">{rows.length} classes</span></div>
      {rows.length ? (
        <div className="class-list" role="list">
          {rows.map((row) => (
            <div className="class-row" role="listitem" key={`${title}-${row.class}`}>
              <span className="class-id">{row.class}</span>
              <span className="class-name">{row.name}</span>
              <strong>{row.amount}</strong>
            </div>
          ))}
        </div>
      ) : <div className="empty-line">{emptyText}</div>}
    </section>
  );
}

function visibleCalculationRows(result, defender) {
  const matched = result.rows
    .filter((row) => row.armourSource === 'Matching armour class')
    .map((row) => ({ ...row, displayClass: row.class, displayName: row.name }));

  const unmatchedBase = result.rows.filter((row) => row.armourSource !== 'Matching armour class' && row.isBase);
  const unmatchedBonus = result.rows.filter((row) => row.armourSource !== 'Matching armour class' && !row.isBase);
  const combined = [];
  for (const [rows, name] of [
    [unmatchedBase, 'Other base classes (base armour)'],
    [unmatchedBonus, 'Other bonus classes (base armour)'],
  ]) {
    const contribution = rows.reduce((sum, row) => sum + row.contribution, 0);
    if (contribution !== 0) {
      combined.push({
        class: null,
        displayClass: '—',
        displayName: name,
        attack: '—',
        armour: defender.baseArmor,
        armourSource: 'DAT base armour fallback',
        contribution,
        isBase: name.startsWith('Other base'),
      });
    }
  }
  return [...matched, ...combined];
}

function FormComparisonTable({ grid, onChooseCell, selectedAttackerId, selectedDefenderId, compact = false }) {
  if (!grid?.cells?.length) return null;
  const { attackerFamily, defenderFamily, cells } = grid;
  return (
    <div className={`comparison-table-wrap ${compact ? 'compact' : ''}`} role="region" aria-label={`${attackerFamily.name} forms against ${defenderFamily.name} forms`} tabIndex={0}>
      <table className="comparison-table">
        <caption className="sr-only">Every attacker form compared against every defender form. Cells show total damage and bonus damage per hit.</caption>
        <thead>
          <tr>
            <th scope="col">Attacker form ↓ / Defender →</th>
            {defenderFamily.forms.map((form) => <th scope="col" key={form.id}>{labelFor(form)}</th>)}
          </tr>
        </thead>
        <tbody>
          {attackerFamily.forms.map((attacker, rowIndex) => (
            <tr key={attacker.id}>
              <th scope="row">{labelFor(attacker)}</th>
              {cells[rowIndex].map(({ defender, result }) => {
                const selected = attacker.id === selectedAttackerId && defender.id === selectedDefenderId;
                return (
                  <td key={defender.id}>
                    <button
                      type="button"
                      className={`comparison-cell ${selected ? 'selected' : ''}`}
                      onClick={() => onChooseCell?.(attacker, defender)}
                      aria-pressed={selected}
                      aria-label={`${labelFor(attacker)} attacking ${labelFor(defender)}: ${result.finalDamage} damage per hit, ${signed(result.bonusDamage)} bonus damage`}
                    >
                      <strong>{result.finalDamage}</strong>
                      <small>{signed(result.bonusDamage)} bonus</small>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RelationshipList({ title, kind, rows, onChoose, onChooseCell }) {
  return (
    <section className="relationship-section" aria-label={title}>
      <div className="section-heading">
        <h3>{title}</h3>
        <span className="count-text">{rows.length} lines</span>
      </div>
      {rows.length ? (
        <div className="relationship-list-scroll">
          {rows.map(({ family, grid, preview, previewBest }) => (
            <article className="relationship-card" key={`${kind}-${family.id}`}>
              <div className="relationship-card-head">
                <div className="relationship-card-title">{lineLabel(family)}</div>
                <button
                  type="button"
                  className="relationship-open"
                  onClick={() => previewBest && onChoose(previewBest.attacker.id, previewBest.defender.id)}
                  aria-label={`Open the strongest ${kind === 'outgoing' ? 'outgoing' : 'incoming'} pairing for the selected form and ${family.name}`}
                >
                  {previewBest ? `${signed(previewBest.result.bonusDamage)} bonus` : 'Open'} <span aria-hidden="true">↗</span>
                </button>
              </div>
              <div className="variant-preview" aria-label={kind === 'outgoing' ? 'Selected attacker against each defender form' : 'Each attacker form against the selected defender'}>
                {preview.map(({ attacker, defender, result }) => {
                  const unit = kind === 'outgoing' ? defender : attacker;
                  return (
                    <button
                      type="button"
                      className="variant-value"
                      key={`${attacker.id}-${defender.id}`}
                      onClick={() => onChoose(attacker.id, defender.id)}
                      aria-label={`${labelFor(attacker)} attacking ${labelFor(defender)}: ${result.finalDamage} total damage, ${signed(result.bonusDamage)} bonus`}
                    >
                      <span>{labelFor(unit)}</span>
                      <strong>{signed(result.bonusDamage)}</strong>
                    </button>
                  );
                })}
              </div>
              <details className="relationship-compare">
                <summary>Compare all {grid.attackerFamily.forms.length} × {grid.defenderFamily.forms.length} forms</summary>
                <FormComparisonTable grid={grid} onChooseCell={onChooseCell} compact />
              </details>
            </article>
          ))}
        </div>
      ) : <div className="empty-line">No positive bonus-damage matchups.</div>}
    </section>
  );
}

function CalculationPanel({ attacker, defender, result, comparisonGrid, onChooseCell }) {
  if (!attacker || !defender || !result) {
    return <section className="calculation-panel"><ChartEmptyState>Select a relationship to inspect its damage calculation.</ChartEmptyState></section>;
  }
  const rows = visibleCalculationRows(result, defender);
  return (
    <section className="calculation-panel" aria-labelledby="calculation-heading">
      <div className="calculation-title-row">
        <div>
          <div className="eyebrow">DAMAGE BREAKDOWN</div>
          <h2 id="calculation-heading">{labelFor(attacker)} <span aria-hidden="true">→</span> {labelFor(defender)}</h2>
        </div>
        <div className="damage-total"><strong>{result.finalDamage}</strong><span>damage / hit</span></div>
      </div>
      <div className="damage-summary">
        <div><span>Base contribution</span><strong>{signed(result.baseDamage)}</strong></div>
        <div><span>Bonus contribution</span><strong className={result.bonusDamage < 0 ? 'negative-value' : 'bonus-value'}>{signed(result.bonusDamage)}</strong></div>
        <div><span>Before minimum damage</span><strong>{signed(result.calculatedDamage)}</strong></div>
      </div>
      {comparisonGrid && (
        <div className="all-forms-comparison">
          <div className="section-heading">
            <h3>Compare evolution forms</h3>
            <span className="count-text">{comparisonGrid.attackerFamily.forms.length} × {comparisonGrid.defenderFamily.forms.length} matchups</span>
          </div>
          <FormComparisonTable
            grid={comparisonGrid}
            onChooseCell={onChooseCell}
            selectedAttackerId={attacker.id}
            selectedDefenderId={defender.id}
          />
        </div>
      )}
      <div className="class-breakdown">
        <div className="section-heading"><h3>Class calculation</h3></div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Damage by attack class">
          <table className="formula-table">
            <caption className="sr-only">Matched attack classes, attack amount, armour used and damage contribution.</caption>
            <thead>
              <tr><th scope="col">Attack class</th><th scope="col">Attack</th><th scope="col">Armour used</th><th scope="col">Contribution</th></tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.class ?? 'other'}-${index}`} className={row.isBase ? 'base-row' : 'bonus-row'}>
                  <td>{row.displayClass !== '—' && <span className="table-class-id">{row.displayClass}</span>}{row.displayName}</td>
                  <td>{row.attack}</td>
                  <td>
                    <strong>{row.armour}</strong>
                    <small>{row.armourSource === 'DAT base armour fallback' ? 'Base armour' : 'Class armour'}</small>
                  </td>
                  <td><strong className={row.contribution < 0 ? 'negative-value' : ''}>{signed(row.contribution)}</strong></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan="3">Calculated hit damage</td><td>{result.finalDamage}</td></tr></tfoot>
          </table>
        </div>
      </div>
    </section>
  );
}

function InfoModal({ onClose }) {
  const modalRef = useRef(null);
  const closeRef = useRef(null);
  const returnFocusRef = useRef(null);
  useEffect(() => {
    returnFocusRef.current = document.activeElement;
    closeRef.current?.focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...(modalRef.current?.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) || [])].filter((element) => element.getAttribute('aria-hidden') !== 'true');
      if (!focusable.length) {
        event.preventDefault();
        modalRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      returnFocusRef.current?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={modalRef} className="info-modal" role="dialog" aria-modal="true" aria-labelledby="notes-heading" tabIndex={-1}>
        <div className="info-modal-head">
          <div><div className="eyebrow">REFERENCE NOTES</div><h2 id="notes-heading">How to read Damage Atlas</h2></div>
          <button ref={closeRef} type="button" className="icon-button close-modal" onClick={onClose} aria-label="Close reference notes">×</button>
        </div>
        <div className="info-note-list">
          <section><h3>Damage calculation</h3><p>Each attack class is compared with the matching armour class. When no matching armour class exists, the defender’s DAT Base Armour is used. Negative attack modifiers are retained. Final damage has a minimum of 1.</p></section>
          <section><h3>Base and bonus damage</h3><p>Base contribution includes classes 3, 4, 31 and 33. All remaining class contributions are shown as bonus damage. In the class table, unmatched classes with non-zero contribution are grouped into a base-armour row.</p></section>
          <section><h3>Evolution forms</h3><p>Upgraded forms share one labelled segment, but every form keeps its own DAT attack and armour values. The comparison matrix shows every attacker-form and defender-form combination.</p></section>
          <section><h3>Ribbons</h3><p>Arrows point from attacker to defender. The full diagram shows all positive bonus-damage relationships. Ribbon widths are normalized within each attacker’s outgoing relationships and each defender’s incoming relationships; use a selected ribbon or the comparison matrix for exact values.</p></section>
          <section><h3>Scope and limitations</h3><p>This uses base DAT values only. It does not apply researched technologies, blacksmith upgrades, civilization effects, elevation, projectile hit/miss, blast damage, trample, or bonus-damage resistance attributes. It is a class calculator, not a full in-game combat simulator.</p></section>
        </div>
      </section>
    </div>
  );
}

export default function App() {
  const [payload, setPayload] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [selectedFamilyId, setSelectedFamilyId] = useState(null);
  const [selectedFormId, setSelectedFormId] = useState(DEFAULT_ATTACKER_ID);
  const [search, setSearch] = useState('');
  const [matchup, setMatchup] = useState({ attacker: DEFAULT_ATTACKER_ID, defender: DEFAULT_DEFENDER_ID });
  const [showStats, setShowStats] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const closeNotes = useCallback(() => setShowNotes(false), []);

  useEffect(() => {
    fetch(DATA_URL)
      .then((response) => { if (!response.ok) throw new Error(`Could not load ${DATA_URL}`); return response.json(); })
      .then((data) => {
        if (!Array.isArray(data.units) || !data.units.length) throw new Error('The bundled dataset has no unit records.');
        setPayload(data);
      })
      .catch((error) => setLoadError(error.message));
  }, []);

  const units = payload?.units || [];
  const families = useMemo(() => buildEvolutionFamilies(units), [units]);
  const { matrix, details } = useMemo(() => buildFamilyRelationshipMatrix(families), [families]);
  const matches = useMemo(() => rankEvolutionMatches(families, search), [families, search]);
  const familyForUnit = useCallback((unitId) => families.find((family) => family.forms.some((form) => form.id === String(unitId))) || null, [families]);

  useEffect(() => {
    if (!families.length) return;
    const defaultForm = units.find((unit) => unit.id === DEFAULT_ATTACKER_ID) || units[0];
    const defaultFamily = familyForUnit(defaultForm.id) || families[0];
    setSelectedFamilyId((current) => current || defaultFamily.id);
    if (!units.some((unit) => unit.id === selectedFormId)) setSelectedFormId(defaultForm.id);
  }, [families, units, selectedFormId, familyForUnit]);

  const focusedFamilyId = search.trim()
    ? (matches.find((match) => match.family.id === selectedFamilyId)?.family.id || matches[0]?.family.id || '__no_match__')
    : null;
  const selectedFamily = search.trim()
    ? (focusedFamilyId !== '__no_match__' ? families.find((family) => family.id === focusedFamilyId) || null : null)
    : (families.find((family) => family.id === selectedFamilyId) || families[0] || null);
  const selectedForm = selectedFamily?.forms.find((form) => form.id === selectedFormId) || selectedFamily?.forms[0] || null;

  const relationships = useMemo(
    () => buildFamilyRelationshipLists(selectedFamily, selectedForm, families),
    [selectedFamily, selectedForm, families],
  );

  const attacker = units.find((unit) => unit.id === matchup.attacker) || null;
  const defender = units.find((unit) => unit.id === matchup.defender) || null;
  const calculation = attacker && defender ? calculateDamage(attacker, defender) : null;
  const attackerFamily = attacker ? familyForUnit(attacker.id) : null;
  const defenderFamily = defender ? familyForUnit(defender.id) : null;
  const comparisonGrid = useMemo(
    () => buildFamilyDamageGrid(attackerFamily, defenderFamily),
    [attackerFamily, defenderFamily],
  );

  const updateMatchupForForm = useCallback((form, familyId) => {
    const formRelationships = buildFormRelationships(form, familyId, families);
    const outgoing = formRelationships.outgoing[0];
    const incoming = formRelationships.incoming[0];
    if (outgoing) setMatchup({ attacker: form.id, defender: outgoing.defender });
    else if (incoming) setMatchup({ attacker: incoming.attacker, defender: form.id });
    else setMatchup({ attacker: form.id, defender: DEFAULT_DEFENDER_ID });
  }, [families]);

  const chooseMatch = (match) => {
    if (!match) return;
    setSelectedFamilyId(match.family.id);
    setSelectedFormId(match.form.id);
    setSearch(labelFor(match.form));
    setShowStats(false);
    updateMatchupForForm(match.form, match.family.id);
  };

  const updateSearch = (value) => {
    setSearch(value);
    if (!value.trim()) {
      const retainedForm = units.find((unit) => unit.id === selectedFormId)
        || units.find((unit) => unit.id === DEFAULT_ATTACKER_ID)
        || units[0];
      const retainedFamily = retainedForm ? familyForUnit(retainedForm.id) : families[0];
      const form = retainedFamily?.forms.find((entry) => entry.id === retainedForm?.id) || retainedFamily?.forms[0];
      if (retainedFamily && form) {
        setSelectedFamilyId(retainedFamily.id);
        setSelectedFormId(form.id);
        updateMatchupForForm(form, retainedFamily.id);
      }
      return;
    }

    const firstMatch = rankEvolutionMatches(families, value)[0];
    if (firstMatch) {
      setSelectedFamilyId(firstMatch.family.id);
      setSelectedFormId(firstMatch.form.id);
      updateMatchupForForm(firstMatch.form, firstMatch.family.id);
    } else {
      setSelectedFamilyId(null);
      setMatchup({ attacker: null, defender: null });
    }
  };

  const selectFamily = useCallback((family) => {
    if (!family) return;
    const currentForm = family.forms.find((form) => form.id === selectedFormId);
    const form = currentForm || family.forms[0];
    setSelectedFamilyId(family.id);
    setSelectedFormId(form.id);
    setSearch(labelFor(form));
    setShowStats(false);
    updateMatchupForForm(form, family.id);
  }, [selectedFormId, updateMatchupForForm]);

  const selectForm = (formId) => {
    const form = selectedFamily?.forms.find((entry) => entry.id === formId);
    if (!form) return;
    setSelectedFormId(form.id);
    setSearch(labelFor(form));
    updateMatchupForForm(form, selectedFamily.id);
  };

  const selectComparisonCell = (attackerForm, defenderForm) => {
    const sourceFamily = familyForUnit(attackerForm.id);
    if (sourceFamily) {
      setSelectedFamilyId(sourceFamily.id);
      setSelectedFormId(attackerForm.id);
      setSearch(labelFor(attackerForm));
    }
    setMatchup({ attacker: attackerForm.id, defender: defenderForm.id });
  };

  const openMatchup = (attackerId, defenderId) => {
    const sourceFamily = familyForUnit(attackerId);
    const sourceForm = units.find((unit) => unit.id === String(attackerId));
    if (sourceFamily && sourceForm) {
      setSelectedFamilyId(sourceFamily.id);
      setSelectedFormId(sourceForm.id);
      setSearch(labelFor(sourceForm));
    }
    setMatchup({ attacker: String(attackerId), defender: String(defenderId) });
  };

  const openRibbonMatchup = useCallback((edge) => {
    if (edge?.attacker && edge?.defender) openMatchup(edge.attacker.id, edge.defender.id);
  }, [familyForUnit, units]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">A</div>
          <div className="brand-name">DAMAGE ATLAS</div>
        </div>
        <button type="button" className="icon-button info-button" onClick={() => setShowNotes(true)} aria-label="Open reference notes">
          <span aria-hidden="true">i</span>
        </button>
      </header>

      <section className="search-block" aria-label="Search the unit roster">
        <SearchBox families={families} value={search} onChange={updateSearch} onChoose={chooseMatch} />
      </section>

      {loadError && <div className="error-banner" role="alert">{loadError}</div>}

      <section className="diagram-panel" aria-label="Unit relationship diagram">
        <div className="panel-head">
          <h1>{focusedFamilyId && selectedFamily ? `${selectedFamily.name} relationships` : 'Unit relationships'}</h1>
          {focusedFamilyId && focusedFamilyId !== '__no_match__' && (
            <button type="button" className="reset-network" onClick={() => updateSearch('')}>Show full network</button>
          )}
        </div>
        <div className="chart-wrap" role="region" aria-label="Interactive chord diagram; scroll to inspect labels on smaller screens" tabIndex={0}>
          {families.length > 0 ? (
            <ChordDiagram
              families={families}
              matrix={matrix}
              details={details}
              focusFamilyId={focusedFamilyId}
              focusForm={selectedForm}
              onSelectFamily={selectFamily}
              onOpenMatchup={openRibbonMatchup}
            />
          ) : <ChartEmptyState>Loading unit relationships…</ChartEmptyState>}
          <p className="sr-only" aria-live="polite" aria-atomic="true">
            {focusedFamilyId === '__no_match__'
              ? 'No unit forms match the current search.'
              : focusedFamilyId
                ? `${labelFor(selectedForm)} selected. Showing its incoming and outgoing relationships.`
                : `Full network. ${families.length} evolution lines and ${details.size} directed positive-damage relationships.`}
          </p>
        </div>
      </section>

      <section className="analysis-grid" aria-label="Selected evolution line and damage breakdown">
        <aside className="inspector-panel" aria-label="Selected evolution line">
          {selectedFamily && selectedForm ? (
            <>
              <div className="inspector-head">
                <div>
                  <div className="eyebrow">SELECTED EVOLUTION LINE</div>
                  <h2>{lineLabel(selectedFamily)}</h2>
                  <div className="unit-type">{selectedFamily.forms.length} forms · {selectedFamily.civilizations.length} civilizations</div>
                </div>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setShowStats((value) => !value)}
                  aria-expanded={showStats}
                  aria-controls="selected-form-stats"
                >
                  {showStats ? 'Hide stats' : 'DAT stats'}
                </button>
              </div>

              <div className="form-picker">
                <label htmlFor="form-select">FORM</label>
                <span className="select-wrap">
                  <select id="form-select" value={selectedForm.id} onChange={(event) => selectForm(event.target.value)}>
                    {selectedFamily.forms.map((form) => (
                      <option value={form.id} key={form.id}>{labelFor(form)}</option>
                    ))}
                  </select>
                </span>
              </div>

              <div className="armor-summary" aria-label={`${labelFor(selectedForm)} armour summary`}>
                <div><span>DAT BASE ARMOUR</span><strong>{selectedForm.baseArmor ?? '—'}</strong></div>
                <div><span>MELEE ARMOUR</span><strong>{selectedForm.displayedMeleeArmor ?? '—'}</strong></div>
                <div><span>PIERCE ARMOUR</span><strong>{selectedForm.displayedPierceArmor ?? '—'}</strong></div>
              </div>

              <div className="relationships-grid">
                <RelationshipList
                  title="DEALS BONUS DAMAGE TO"
                  kind="outgoing"
                  rows={relationships.outgoing}
                  onChoose={openMatchup}
                  onChooseCell={selectComparisonCell}
                />
                <RelationshipList
                  title="RECEIVES BONUS DAMAGE FROM"
                  kind="incoming"
                  rows={relationships.incoming}
                  onChoose={openMatchup}
                  onChooseCell={selectComparisonCell}
                />
              </div>

              <div className="raw-stats" id="selected-form-stats" hidden={!showStats}>
                <ClassTable title="ATTACK CLASSES" pairs={selectedForm.attacks} emptyText="No attack classes." />
                <ClassTable title="ARMOUR CLASSES" pairs={selectedForm.armours} emptyText="No armour classes." />
              </div>
            </>
          ) : <ChartEmptyState>No unit form selected.</ChartEmptyState>}
        </aside>

        <CalculationPanel
          attacker={attacker}
          defender={defender}
          result={calculation}
          comparisonGrid={comparisonGrid}
          onChooseCell={selectComparisonCell}
        />
      </section>

      {showNotes && <InfoModal onClose={closeNotes} />}
    </main>
  );
}
