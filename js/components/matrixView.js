import {
  DIMENSIONS,
  DIMENSION_MAP,
  LEVEL_ORDER,
  PROVIDER_MAP,
  REASONING_LEVELS,
  REASONING_LEVEL_MAP,
  SIMPLE_PRESET_MAP,
  TIME_WINDOWS,
} from '../data/presets.js';
import { buildMatrixData, getHighestSupportedLevelAtOrBelow } from '../engine/scoring.js';
import { patchState } from '../state/store.js';
import {
  escapeHtml,
  formatLatency,
  formatScore,
  formatTokens,
  formatUsd,
} from '../utils/format.js';

const MATRIX_METRICS = [
  {
    id: 'totalScore',
    label: 'Punteggio AInfo',
    dynamicOnWeights: true,
    dynamicOnTask: true,
    higherIsBetter: true,
    fmt: (e) => formatScore(e.totalScore),
    sub: (e) => `${formatUsd(e.metrics.taskCostUsd)} · ${formatLatency(e.metrics.ttftSec)}`,
  },
  {
    id: 'taskCost',
    label: 'Costo Reale / Task',
    dynamicOnWeights: false,
    dynamicOnTask: true,
    higherIsBetter: false,
    fmt: (e) => formatUsd(e.metrics.taskCostUsd),
    sub: (e) => `AInfo ${formatScore(e.totalScore)} · ${formatTokens(e.metrics.thinkingTokens)} think`,
  },
  {
    id: 'thinkingTokens',
    label: 'Thinking Tokens',
    dynamicOnWeights: false,
    dynamicOnTask: true,
    higherIsBetter: false,
    fmt: (e) => formatTokens(e.metrics.thinkingTokens),
    sub: (e) => `AInfo ${formatScore(e.totalScore)} · Out ${formatTokens(e.metrics.totalOutputBilledTokens)}`,
  },
  {
    id: 'reasoningDepth',
    label: 'Profondità Ragionamento',
    dynamicOnWeights: false,
    dynamicOnTask: false,
    higherIsBetter: true,
    fmt: (e) => `${Math.round(e.dimensionScores.reasoningDepth)} / 100`,
    sub: (e) => `AInfo ${formatScore(e.totalScore)} · Coding ${Math.round(e.dimensionScores.coding)}`,
  },
  {
    id: 'coding',
    label: 'Coding & Agenti',
    dynamicOnWeights: false,
    dynamicOnTask: false,
    higherIsBetter: true,
    fmt: (e) => `${Math.round(e.dimensionScores.coding)} / 100`,
    sub: (e) => `AInfo ${formatScore(e.totalScore)} · Rag. ${Math.round(e.dimensionScores.reasoningDepth)}`,
  },
  {
    id: 'ttftSec',
    label: 'Latenza (TTFT)',
    dynamicOnWeights: false,
    dynamicOnTask: false,
    higherIsBetter: false,
    fmt: (e) => formatLatency(e.metrics.ttftSec),
    sub: (e) => `AInfo ${formatScore(e.totalScore)} · ${Math.round(e.metrics.tokensPerSec)} tok/s`,
  },
];

function getMetricValue(entry, metricId) {
  switch (metricId) {
    case 'totalScore': return entry.totalScore;
    case 'reasoningDepth': return entry.dimensionScores.reasoningDepth;
    case 'coding': return entry.dimensionScores.coding;
    case 'taskCost': return entry.metrics.taskCostUsd;
    case 'ttftSec': return entry.metrics.ttftSec;
    case 'thinkingTokens': return entry.metrics.thinkingTokens;
    default: return entry.totalScore;
  }
}

function getRowSortEntry(row, state) {
  if (state.reasoningLevel !== 'all') {
    if (row.cells[state.reasoningLevel]) {
      return row.cells[state.reasoningLevel];
    }
    const fallback = getHighestSupportedLevelAtOrBelow(row.model, state.reasoningLevel);
    if (fallback && row.cells[fallback]) {
      return row.cells[fallback];
    }
  }
  return null;
}

export function renderMatrixView(container, state, result, { onOpenDetail }) {
  const { filteredModels, effectiveWeights, taskSim } = result;
  const activePreset = SIMPLE_PRESET_MAP[state.simplePresetId];
  const softMods = state.paramMode === 'simple'
    ? (activePreset?.requiredModalities || [])
    : [];

  const metric = MATRIX_METRICS.find((m) => m.id === state.matrixMetric) || MATRIX_METRICS[0];
  const rows = buildMatrixData(filteredModels, effectiveWeights, taskSim, softMods);

  const focusCol = state.reasoningLevel !== 'all' ? state.reasoningLevel : null;
  const recCol = state.paramMode === 'simple' ? (activePreset?.recommendedLevel || null) : null;

  // Sort rows by focused reasoning level column (when a specific level is selected) or best across all levels
  rows.sort((a, b) => {
    let aVal;
    let bVal;
    if (focusCol) {
      const aEntry = getRowSortEntry(a, state);
      const bEntry = getRowSortEntry(b, state);
      aVal = aEntry ? getMetricValue(aEntry, metric.id) : (metric.higherIsBetter ? -Infinity : Infinity);
      bVal = bEntry ? getMetricValue(bEntry, metric.id) : (metric.higherIsBetter ? -Infinity : Infinity);
    } else {
      const aVals = LEVEL_ORDER.map((l) => a.cells[l]).filter(Boolean).map((e) => getMetricValue(e, metric.id));
      const bVals = LEVEL_ORDER.map((l) => b.cells[l]).filter(Boolean).map((e) => getMetricValue(e, metric.id));
      aVal = aVals.length ? (metric.higherIsBetter ? Math.max(...aVals) : Math.min(...aVals)) : (metric.higherIsBetter ? -Infinity : Infinity);
      bVal = bVals.length ? (metric.higherIsBetter ? Math.max(...bVals) : Math.min(...bVals)) : (metric.higherIsBetter ? -Infinity : Infinity);
    }
    return metric.higherIsBetter ? bVal - aVal : aVal - bVal;
  });

  // Compute column and global min/max for heatmap + progress bars
  const allVals = [];
  const colBest = {};
  for (const lvl of LEVEL_ORDER) {
    const vals = rows.map((r) => r.cells[lvl]).filter(Boolean).map((e) => getMetricValue(e, metric.id));
    if (vals.length > 0) {
      colBest[lvl] = metric.higherIsBetter ? Math.max(...vals) : Math.min(...vals);
      allVals.push(...vals);
    }
  }
  const minVal = allVals.length ? Math.min(...allVals) : 0;
  const maxVal = allVals.length ? Math.max(...allVals) : 1;
  const globalBest = metric.higherIsBetter ? maxVal : minVal;

  function goodnessRatio(val) {
    if (!metric.higherIsBetter && val > 0 && minVal > 0 && maxVal / minVal > 8) {
      // Log normalization for wide-range metrics like taskCost / TTFT / thinkingTokens
      const lMin = Math.log10(minVal);
      const lMax = Math.log10(maxVal);
      const lSpan = lMax - lMin || 1;
      return 1 - (Math.log10(val) - lMin) / lSpan;
    }
    const span = maxVal - minVal || 1;
    const r = (val - minVal) / span;
    return metric.higherIsBetter ? r : 1 - r;
  }

  function cellVisuals(val) {
    const ratio = Math.max(0, Math.min(1, goodnessRatio(val)));
    const isLight = state.theme === 'light';
    let bg;
    let barColor;
    if (ratio >= 0.74) {
      bg = isLight ? `rgba(77, 124, 15, ${(0.11 + (ratio - 0.74) * 0.36).toFixed(2)})` : `rgba(132, 204, 22, ${(0.14 + (ratio - 0.74) * 0.45).toFixed(2)})`;
      barColor = isLight ? '#4D7C0F' : '#84CC16';
    } else if (ratio >= 0.48) {
      bg = isLight ? `rgba(2, 132, 199, ${(0.08 + (ratio - 0.48) * 0.3).toFixed(2)})` : `rgba(56, 189, 248, ${(0.10 + (ratio - 0.48) * 0.36).toFixed(2)})`;
      barColor = isLight ? '#0284C7' : '#38BDF8';
    } else if (ratio >= 0.24) {
      bg = isLight ? `rgba(224, 79, 0, ${(0.09 + (0.48 - ratio) * 0.28).toFixed(2)})` : `rgba(255, 92, 0, ${(0.10 + (0.48 - ratio) * 0.36).toFixed(2)})`;
      barColor = isLight ? '#E04F00' : '#FF5C00';
    } else {
      bg = isLight ? `rgba(220, 38, 38, ${(0.09 + (0.24 - ratio) * 0.32).toFixed(2)})` : `rgba(244, 63, 94, ${(0.12 + (0.24 - ratio) * 0.45).toFixed(2)})`;
      barColor = isLight ? '#DC2626' : '#F43F5E';
    }

    let barPct;
    if (metric.id === 'totalScore' || metric.id === 'reasoningDepth' || metric.id === 'coding') {
      barPct = Math.max(8, Math.min(100, Math.round(val)));
    } else {
      barPct = Math.round(12 + ratio * 88);
    }
    return { bg, barColor, barPct };
  }

  const levelLabel = focusCol
    ? (REASONING_LEVEL_MAP[focusCol]?.label || focusCol)
    : 'Tutti i livelli (migliore per riga)';
  const twLabel = TIME_WINDOWS.find((t) => t.id === state.timeWindow)?.label || state.timeWindow;
  const balanceVal = Number(state.speedVsIntelligence ?? 0);
  const balanceBadge = state.paramMode === 'simple' && balanceVal !== 0
    ? ` (${balanceVal > 0 ? `+${balanceVal} Intelligenza` : `${balanceVal} Velocità/Costo`})`
    : '';
  const modeLabel = state.paramMode === 'simple'
    ? `${activePreset?.name || 'Parametri Semplici'}${balanceBadge}`
    : 'Parametri Complessi (pesi personalizzati)';

  const sortedDims = [...DIMENSIONS]
    .map((d) => ({ ...d, pct: Math.round((effectiveWeights[d.id] ?? 0) * 100), rawWeight: effectiveWeights[d.id] ?? 0 }))
    .filter((d) => d.rawWeight > 0.005)
    .sort((a, b) => b.rawWeight - a.rawWeight);

  const staticMetricNotice = !metric.dynamicOnWeights
    ? `
      <div class="info-banner" style="margin-bottom:14px;">
        <div>
          ${
            metric.dynamicOnTask
              ? `<strong>${escapeHtml(metric.label)}</strong> varia con i token del profilo d’uso (${formatTokens(taskSim.inputTokens)} in / ${formatTokens(taskSim.outputTokens)} out), ma non con i pesi di bilanciamento.`
              : `<strong>${escapeHtml(metric.label)}</strong> mostra il punteggio tecnico grezzo del modello (fisso, indipendente dai Parametri Semplici).`
          }
          Il punteggio pesato <strong>AInfo</strong> resta visibile sotto ogni valore.
        </div>
        <button type="button" class="action-btn is-primary" id="mx-switch-total">Mostra Punteggio AInfo dinamico</button>
      </div>`
    : '';

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Matrice Livelli di Ragionamento</h1>
        <p class="view-subtitle">Confronta come ogni modello scala su Low, Medium, High ed Extra High in base ai tuoi parametri attivi. Clicca su un’intestazione per ordinare per colonna o su una cella per i dettagli.</p>
      </div>
      ${
        recCol && state.reasoningLevel !== recCol
          ? `<button type="button" class="action-btn" id="mx-focus-recommended">Ordina per livello consigliato (${escapeHtml(REASONING_LEVEL_MAP[recCol]?.shortLabel || recCol)})</button>`
          : ''
      }
    </div>

    <div class="context-strip">
      <span class="ctx-pill"><strong>${rows.length}</strong> modelli in matrice</span>
      <span class="ctx-pill">Profilo: <strong>${escapeHtml(modeLabel)}</strong></span>
      <span class="ctx-pill">Ordine righe: <strong>${escapeHtml(levelLabel)}</strong></span>
      <span class="ctx-pill">Periodo: <strong>${escapeHtml(twLabel)}</strong></span>
      <span class="ctx-pill">Simulazione: <strong>${formatTokens(taskSim.inputTokens)}</strong> in / <strong>${formatTokens(taskSim.outputTokens)}</strong> out (${Math.round(taskSim.cacheHitRatio * 100)}% cache)</span>
    </div>

    <div class="matrix-weights-card" aria-label="Distribuzione pesi attivi">
      <div class="matrix-weights-head">
        <span class="sb-label">Pesi attivi nel Punteggio AInfo</span>
        <div class="matrix-weights-legend">
          ${sortedDims.slice(0, 5).map((d) => `
            <span class="mw-chip">
              <span class="dim-dot" style="background:${d.color}"></span>
              <span>${escapeHtml(d.shortLabel)}</span>
              <strong>${d.pct}%</strong>
            </span>`).join('')}
        </div>
      </div>
      <div class="matrix-weights-track">
        ${sortedDims.map((d) => `
          <div class="matrix-weights-seg" style="width:${(d.rawWeight * 100).toFixed(2)}%;background:${d.color};" title="${escapeHtml(d.label)}: ${d.pct}%"></div>`).join('')}
      </div>
    </div>

    <div class="pill-bar" role="group" aria-label="Metrica matrice">
      ${MATRIX_METRICS.map((m) => `
        <button type="button" class="filter-pill ${metric.id === m.id ? 'is-active' : ''}" data-matrix-metric="${m.id}">
          ${escapeHtml(m.label)}${m.id === 'totalScore' ? ' ★' : ''}
        </button>`).join('')}
    </div>

    ${staticMetricNotice}

    ${
      rows.length === 0
        ? `
          <div class="empty-state">
            <h3>Nessun modello disponibile per la matrice</h3>
            <p>Modifica i filtri nella barra laterale per visualizzare i modelli.</p>
          </div>`
        : `
          <div class="table-card">
            <div class="table-scroll">
              <table class="matrix-table">
                <thead>
                  <tr>
                    <th style="min-width:242px;">Modello (${focusCol ? `ordinato @ ${escapeHtml(REASONING_LEVEL_MAP[focusCol]?.shortLabel || focusCol)}` : 'ordinato per max riga'})</th>
                    ${REASONING_LEVELS.map((lvl) => {
                      const isFocused = focusCol === lvl.id;
                      const isRec = recCol === lvl.id;
                      return `
                        <th class="matrix-col-th ${isFocused ? 'is-focus-col' : ''}" data-focus-col="${lvl.id}" title="Clicca per ordinare la matrice sul livello ${escapeHtml(lvl.label)}">
                          <div class="matrix-col-head">
                            <span class="level-pill ${lvl.id}">${escapeHtml(lvl.label)}</span>
                            <div class="matrix-col-tags">
                              ${isFocused ? '<span class="matrix-col-tag is-focus">Ordine attivo</span>' : ''}
                              ${isRec ? '<span class="matrix-col-tag is-rec">Consigliato</span>' : ''}
                            </div>
                          </div>
                        </th>`;
                    }).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${rows
                    .map(({ model, cells }, idx) => {
                      const rank = idx + 1;
                      const prov = PROVIDER_MAP[model.provider];
                      const rowVals = LEVEL_ORDER.map((l) => cells[l]).filter(Boolean).map((e) => getMetricValue(e, metric.id));
                      const rowBest = rowVals.length
                        ? (metric.higherIsBetter ? Math.max(...rowVals) : Math.min(...rowVals))
                        : null;

                      return `
                        <tr>
                          <td>
                            <div style="display:flex;align-items:center;gap:10px;">
                              <span class="matrix-rank-badge rank-${rank}">#${rank}</span>
                              <span class="prov-dot" style="--prov-color:${prov?.accent || '#4F8BFF'}"></span>
                              <div>
                                <div style="font-weight:700;color:var(--text-0);">${escapeHtml(model.name)}</div>
                                <div style="font-size:11px;color:var(--text-2);">${escapeHtml(prov?.shortName || model.provider)} · $${model.pricing.inputPer1M.toFixed(2)}/$${model.pricing.outputPer1M.toFixed(2)}</div>
                              </div>
                            </div>
                          </td>
                          ${LEVEL_ORDER.map((lvl) => {
                            const entry = cells[lvl];
                            const isFocused = focusCol === lvl;
                            if (!entry) {
                              return `<td class="${isFocused ? 'is-focus-col' : ''}"><div class="matrix-na">Non supportato</div></td>`;
                            }
                            const val = getMetricValue(entry, metric.id);
                            const isGlobalBest = Math.abs(val - globalBest) < 1e-9;
                            const isColBest = Math.abs(val - colBest[lvl]) < 1e-9;
                            const isRowBest = rowBest !== null && Math.abs(val - rowBest) < 1e-9;
                            const vis = cellVisuals(val);
                            const topDim = DIMENSION_MAP[entry.topDimension];

                            return `
                              <td class="${isFocused ? 'is-focus-col' : ''}">
                                <button type="button"
                                  class="matrix-cell-btn ${isGlobalBest ? 'is-global-best' : isColBest ? 'is-col-best' : ''}"
                                  style="--cell-bg:${vis.bg}"
                                  data-open-matrix="${escapeHtml(entry.key)}"
                                  title="${escapeHtml(model.name)} @ ${escapeHtml(lvl)} — ${escapeHtml(entry.reasonSummary)}">
                                  <div class="matrix-cell-top">
                                    <span class="matrix-cell-main">${isGlobalBest ? '★ ' : ''}${escapeHtml(metric.fmt(entry))}</span>
                                    ${
                                      metric.id === 'totalScore' && topDim
                                        ? `<span class="matrix-cell-driver" title="Fattore principale: ${escapeHtml(topDim.label)}"><span class="dim-dot" style="background:${topDim.color}"></span>${escapeHtml(topDim.shortLabel)}</span>`
                                        : isRowBest
                                          ? '<span class="matrix-cell-driver">Top riga</span>'
                                          : ''
                                    }
                                  </div>
                                  <div class="matrix-cell-bar">
                                    <div class="matrix-cell-bar-fill" style="width:${vis.barPct}%;background:${vis.barColor};"></div>
                                  </div>
                                  <span class="matrix-cell-sub">${escapeHtml(metric.sub(entry))}</span>
                                </button>
                              </td>`;
                          }).join('')}
                        </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div class="chart-legend" style="border-top:none;margin-top:8px;">
            <span class="legend-item"><span style="display:inline-block;width:12px;height:12px;border-radius:3px;border:2px solid var(--gold);"></span> Migliore assoluto della matrice</span>
            <span class="legend-item"><span style="display:inline-block;width:12px;height:12px;border-radius:3px;border:2px solid rgba(56,189,248,0.65);"></span> Migliore della colonna</span>
            <span class="legend-item">${metric.higherIsBetter ? 'Verde/Azzurro = valore più alto (migliore)' : 'Verde/Azzurro = valore più basso (migliore)'}</span>
          </div>`
    }
  `;

  container.querySelectorAll('[data-matrix-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      patchState({ matrixMetric: btn.dataset.matrixMetric }, { sidebar: false, main: true, header: false });
    });
  });

  container.querySelector('#mx-switch-total')?.addEventListener('click', () => {
    patchState({ matrixMetric: 'totalScore' }, { sidebar: false, main: true, header: false });
  });

  container.querySelector('#mx-focus-recommended')?.addEventListener('click', () => {
    if (recCol) {
      patchState({ reasoningLevel: recCol }, { sidebar: true, main: true, header: false });
    }
  });

  container.querySelectorAll('[data-focus-col]').forEach((th) => {
    th.addEventListener('click', () => {
      const col = th.dataset.focusCol;
      const next = state.reasoningLevel === col ? 'all' : col;
      patchState({ reasoningLevel: next }, { sidebar: true, main: true, header: false });
    });
  });

  container.querySelectorAll('[data-open-matrix]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenDetail?.(btn.dataset.openMatrix));
  });
}
