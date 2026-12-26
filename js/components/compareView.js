import { DIMENSIONS, LEVEL_ORDER, PROVIDER_MAP, REASONING_LEVEL_MAP, SIMPLE_PRESET_MAP } from '../data/presets.js';
import { scoreEntry } from '../engine/scoring.js';
import { setCompareIds } from '../state/store.js';
import {
  compareEntryKey,
  escapeHtml,
  formatDateIt,
  formatLatency,
  formatPricePer1M,
  formatScore,
  formatTokens,
  formatUsd,
  modalityLabel,
  parseCompareKey,
} from '../utils/format.js';

const SLOT_COLORS = ['#4F8BFF', '#E07A5F', '#10B981', '#F59E0B'];

export function renderCompareView(container, state, result, { onOpenDetail, onToast }) {
  const { entries, effectiveWeights, taskSim } = result;
  const softMods = state.paramMode === 'simple'
    ? (SIMPLE_PRESET_MAP[state.simplePresetId]?.requiredModalities || [])
    : [];

  // Resolve pinned compare keys against full model catalog so items stay visible even if filters change
  const modelMap = new Map(state.models.map((m) => [m.id, m]));
  const pinnedEntries = state.compareIds
    .map((key) => {
      const { modelId, levelId } = parseCompareKey(key);
      const model = modelMap.get(modelId);
      if (!model || !model.levels?.[levelId]) return null;
      return scoreEntry(model, levelId, effectiveWeights, taskSim, {
        requestedLevel: levelId,
        softRequiredModalities: softMods,
      });
    })
    .filter(Boolean);

  // Build dropdown options from ALL available model@level pairs (curated + custom)
  const allOptions = [];
  for (const m of state.models) {
    for (const lvl of LEVEL_ORDER) {
      if (!m.supportedLevels.includes(lvl) || !m.levels?.[lvl]) continue;
      allOptions.push({
        key: compareEntryKey(m.id, lvl),
        label: `${m.name} — ${REASONING_LEVEL_MAP[lvl]?.label || lvl}`,
      });
    }
  }

  const pickersHtml = `
    <div class="compare-pickers">
      ${[0, 1, 2, 3]
        .map((slotIdx) => {
          const currentKey = state.compareIds[slotIdx] || '';
          const color = SLOT_COLORS[slotIdx];
          return `
            <div class="compare-slot">
              <div class="compare-slot-head">
                <span style="display:inline-flex;align-items:center;gap:6px;">
                  <span style="width:9px;height:9px;border-radius:50%;background:${color};display:inline-block;"></span>
                  Slot ${slotIdx + 1}
                </span>
                ${currentKey ? `<button type="button" class="tiny-btn" data-clear-slot="${slotIdx}">Rimuovi</button>` : ''}
              </div>
              <select data-compare-slot="${slotIdx}" style="width:100%;padding:6px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-2);color:var(--text-0);font-size:12px;">
                <option value="">— Seleziona modello @ livello —</option>
                ${allOptions
                  .map((o) => `<option value="${escapeHtml(o.key)}" ${o.key === currentKey ? 'selected' : ''}>${escapeHtml(o.label)}</option>`)
                  .join('')}
              </select>
            </div>`;
        })
        .join('')}
    </div>
  `;

  const headerHtml = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Confronto Testa a Testa</h1>
        <p class="view-subtitle">Metti fianco a fianco fino a 4 combinazioni Modello @ Livello su radar 7 assi, costi reali, thinking token e specifiche.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${entries.length >= 2 ? `<button type="button" class="action-btn is-primary" id="cmp-load-top3">Confronta i Top ${Math.min(3, entries.length)} attuali</button>` : ''}
        ${state.compareIds.length > 0 ? `<button type="button" class="action-btn" id="cmp-clear-all">Svuota slot</button>` : ''}
      </div>
    </div>
    ${pickersHtml}
  `;

  if (pinnedEntries.length < 2) {
    container.innerHTML = `
      ${headerHtml}
      <div class="empty-state">
        <h3>Seleziona almeno 2 modelli da confrontare</h3>
        <p>Puoi usare i selettori qui sopra, cliccare “+ Confronta” nella Classifica, oppure caricare automaticamente i migliori della tua ricerca attuale.</p>
        ${entries.length >= 2 ? `<button type="button" class="action-btn is-primary" id="cmp-empty-top3">Carica i Top ${Math.min(3, entries.length)} attuali</button>` : ''}
      </div>
    `;
    bindPickerEvents(container, state, entries, onToast);
    return;
  }

  const radarSvg = buildRadarSvg(pinnedEntries);

  const summaryCards = pinnedEntries
    .map((e, i) => {
      const prov = PROVIDER_MAP[e.model.provider];
      return `
        <div class="panel-card" style="border-left:3px solid ${SLOT_COLORS[i]};">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <div style="font-size:15px;font-weight:800;">${escapeHtml(e.model.name)}</div>
              <div style="font-size:12px;color:var(--text-2);display:flex;align-items:center;gap:6px;margin-top:2px;">
                <span class="prov-dot" style="--prov-color:${prov?.accent || '#4F8BFF'}"></span>
                ${escapeHtml(prov?.company || e.model.provider)}
                <span class="level-pill ${e.levelId}">${escapeHtml(e.levelLabel)}</span>
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-family:var(--font-mono);font-size:20px;font-weight:800;color:${SLOT_COLORS[i]};">${formatScore(e.totalScore)}</div>
              <div style="font-size:10px;color:var(--text-2);text-transform:uppercase;">AInfo Score</div>
            </div>
          </div>
          <div style="font-size:12px;color:var(--text-1);">${escapeHtml(e.reasonSummary)}</div>
          <button type="button" class="tiny-btn" style="align-self:flex-start;" data-cmp-detail="${escapeHtml(e.key)}">Apri scheda completa</button>
        </div>`;
    })
    .join('');

  const rows = [
    { label: 'Punteggio AInfo', values: pinnedEntries.map((e) => e.totalScore), higher: true, fmt: (v) => formatScore(v) },
    ...DIMENSIONS.map((d) => ({
      label: `${d.label} (0–100)`,
      values: pinnedEntries.map((e) => Math.round(e.dimensionScores[d.id])),
      higher: true,
      fmt: (v) => String(v),
    })),
    { label: 'Prezzo Input / 1M', values: pinnedEntries.map((e) => e.model.pricing.inputPer1M), higher: false, fmt: (v) => formatPricePer1M(v) },
    { label: 'Prezzo Output / 1M', values: pinnedEntries.map((e) => e.model.pricing.outputPer1M), higher: false, fmt: (v) => formatPricePer1M(v) },
    { label: 'Prezzo Cached Input / 1M', values: pinnedEntries.map((e) => e.model.promptCaching ? e.model.pricing.cachedInputPer1M : e.model.pricing.inputPer1M), higher: false, fmt: (v) => formatPricePer1M(v) },
    { label: 'Thinking Token stimati', values: pinnedEntries.map((e) => e.metrics.thinkingTokens), higher: false, fmt: (v) => formatTokens(v) },
    { label: 'Costo Reale / Task', values: pinnedEntries.map((e) => e.metrics.taskCostUsd), higher: false, fmt: (v) => formatUsd(v) },
    { label: 'Costo per 1.000 Task', values: pinnedEntries.map((e) => e.metrics.costPer1kTasksUsd), higher: false, fmt: (v) => formatUsd(v) },
    { label: 'Latenza TTFT', values: pinnedEntries.map((e) => e.metrics.ttftSec), higher: false, fmt: (v) => formatLatency(v) },
    { label: 'Tempo totale risposta', values: pinnedEntries.map((e) => e.metrics.totalResponseSec), higher: false, fmt: (v) => formatLatency(v) },
    { label: 'Velocità Output', values: pinnedEntries.map((e) => e.metrics.tokensPerSec), higher: true, fmt: (v) => `${Math.round(v)} tok/s` },
    { label: 'Finestra Contesto', values: pinnedEntries.map((e) => e.model.contextWindow), higher: true, fmt: (v) => formatTokens(v) },
    { label: 'Max Output', values: pinnedEntries.map((e) => e.model.maxOutput), higher: true, fmt: (v) => formatTokens(v) },
    { label: 'Modalità', values: pinnedEntries.map((e) => e.model.modalities.map(modalityLabel).join(', ')), higher: null, fmt: (v) => v },
    { label: 'Data rilascio', values: pinnedEntries.map((e) => e.model.releaseDate), higher: null, fmt: (v) => formatDateIt(v) },
  ];

  container.innerHTML = `
    ${headerHtml}
    <div class="compare-top-grid">
      <div class="chart-card" style="display:flex;flex-direction:column;align-items:center;justify-content:center;">
        ${radarSvg}
        <div class="chart-legend" style="justify-content:center;width:100%;">
          ${pinnedEntries
            .map(
              (e, i) => `
              <span class="legend-item">
                <span style="width:10px;height:10px;border-radius:50%;background:${SLOT_COLORS[i]};display:inline-block;"></span>
                ${escapeHtml(e.model.name)} (${escapeHtml(e.levelLabel)})
              </span>`
            )
            .join('')}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;justify-content:center;">
        ${summaryCards}
      </div>
    </div>

    <div class="table-card">
      <div class="table-scroll">
        <table class="compare-table">
          <thead>
            <tr>
              <th style="min-width:210px;">Parametro</th>
              ${pinnedEntries
                .map(
                  (e, i) => `
                  <th>
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span style="width:8px;height:8px;border-radius:50%;background:${SLOT_COLORS[i]};display:inline-block;"></span>
                      <span>${escapeHtml(e.model.name)}</span>
                    </div>
                    <span class="level-pill ${e.levelId}" style="margin-top:4px;">${escapeHtml(e.levelLabel)}</span>
                  </th>`
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((row) => {
                let bestVal = null;
                if (row.higher === true) bestVal = Math.max(...row.values);
                if (row.higher === false) bestVal = Math.min(...row.values);
                return `
                  <tr>
                    <td style="font-weight:600;color:var(--text-1);">${escapeHtml(row.label)}</td>
                    ${row.values
                      .map((v) => {
                        const isBest = bestVal !== null && Math.abs(v - bestVal) < 1e-9;
                        return `<td class="${row.higher !== null ? 'mono' : ''} ${isBest ? 'is-best' : ''}">${isBest ? '✓ ' : ''}${escapeHtml(row.fmt(v))}</td>`;
                      })
                      .join('')}
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  bindPickerEvents(container, state, entries, onToast);
  container.querySelectorAll('[data-cmp-detail]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenDetail?.(btn.dataset.cmpDetail));
  });
}

function buildRadarSvg(pinnedEntries) {
  const size = 380;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 128;
  const n = DIMENSIONS.length;

  const angleAt = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;

  const rings = [20, 40, 60, 80, 100].map((pct) => {
    const r = (radius * pct) / 100;
    const pts = DIMENSIONS.map((_, i) => {
      const a = angleAt(i);
      return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
    }).join(' ');
    return `<polygon points="${pts}" fill="none" stroke="var(--border-strong)" stroke-width="${pct === 100 ? 1.2 : 0.8}" opacity="${pct === 100 ? 0.7 : 0.45}"/>`;
  });

  const spokes = DIMENSIONS.map((dim, i) => {
    const a = angleAt(i);
    const x2 = cx + Math.cos(a) * radius;
    const y2 = cy + Math.sin(a) * radius;
    const lx = cx + Math.cos(a) * (radius + 26);
    const ly = cy + Math.sin(a) * (radius + 22);
    const anchor = Math.abs(Math.cos(a)) < 0.2 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
    return `
      <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--border)" stroke-width="1"/>
      <text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" fill="var(--text-1)" font-size="11" font-weight="600">${escapeHtml(dim.shortLabel)}</text>
    `;
  });

  const polygons = pinnedEntries.map((entry, idx) => {
    const color = SLOT_COLORS[idx];
    const pts = DIMENSIONS.map((dim, i) => {
      const val = Math.max(0, Math.min(100, entry.dimensionScores[dim.id] ?? 0));
      const r = (radius * val) / 100;
      const a = angleAt(i);
      return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
    }).join(' ');
    const dots = DIMENSIONS.map((dim, i) => {
      const val = Math.max(0, Math.min(100, entry.dimensionScores[dim.id] ?? 0));
      const r = (radius * val) / 100;
      const a = angleAt(i);
      return `<circle cx="${(cx + Math.cos(a) * r).toFixed(1)}" cy="${(cy + Math.sin(a) * r).toFixed(1)}" r="3.2" fill="${color}" stroke="var(--bg-1)" stroke-width="1"/>`;
    }).join('');
    return `<polygon points="${pts}" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2.2"/>${dots}`;
  });

  return `
    <svg class="radar-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Grafico radar a 7 assi">
      ${rings.join('')}
      ${spokes.join('')}
      ${polygons.join('')}
    </svg>
  `;
}

function bindPickerEvents(container, state, entries, onToast) {
  const loadTop = () => {
    const topKeys = entries.slice(0, Math.min(3, entries.length)).map((e) => e.key);
    setCompareIds(topKeys);
    onToast?.(`Caricati i Top ${topKeys.length} modelli nel confronto.`, 'success');
  };

  container.querySelector('#cmp-load-top3')?.addEventListener('click', loadTop);
  container.querySelector('#cmp-empty-top3')?.addEventListener('click', loadTop);
  container.querySelector('#cmp-clear-all')?.addEventListener('click', () => {
    setCompareIds([]);
  });

  container.querySelectorAll('[data-compare-slot]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const idx = Number(sel.dataset.compareSlot);
      const next = [...state.compareIds];
      if (e.target.value) {
        next[idx] = e.target.value;
      } else {
        next.splice(idx, 1);
      }
      setCompareIds(next.filter(Boolean));
    });
  });

  container.querySelectorAll('[data-clear-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.clearSlot);
      const next = state.compareIds.filter((_, i) => i !== idx);
      setCompareIds(next);
    });
  });
}
