import { PROVIDER_MAP } from '../data/presets.js';
import { computeParetoFrontier } from '../engine/scoring.js';
import { patchState } from '../state/store.js';
import { escapeHtml, formatLatency, formatScore, formatTokens, formatUsd } from '../utils/format.js';

const X_AXES = [
  { id: 'taskCost', label: 'Costo Reale / Task ($)', isLog: true, lowerIsBetter: true, fmt: (v) => formatUsd(v) },
  { id: 'ttftSec', label: 'Latenza TTFT (s)', isLog: true, lowerIsBetter: true, fmt: (v) => formatLatency(v) },
  { id: 'tokensPerSec', label: 'Velocità Output (tok/s)', isLog: false, lowerIsBetter: false, fmt: (v) => `${Math.round(v)} tok/s` },
];

const Y_AXES = [
  { id: 'totalScore', label: 'Punteggio AInfo', fmt: (v) => formatScore(v) },
  { id: 'reasoningDepth', label: 'Profondità Ragionamento', fmt: (v) => `${Math.round(v)}` },
  { id: 'coding', label: 'Coding & Agenti', fmt: (v) => `${Math.round(v)}` },
  { id: 'generalQuality', label: 'Qualità Generale', fmt: (v) => `${Math.round(v)}` },
];

function getAxisVal(entry, id) {
  switch (id) {
    case 'taskCost': return Math.max(0.00005, entry.metrics.taskCostUsd);
    case 'ttftSec': return Math.max(0.1, entry.metrics.ttftSec);
    case 'tokensPerSec': return entry.metrics.tokensPerSec;
    case 'totalScore': return entry.totalScore;
    case 'reasoningDepth': return entry.dimensionScores.reasoningDepth;
    case 'coding': return entry.dimensionScores.coding;
    case 'generalQuality': return entry.dimensionScores.generalQuality;
    default: return entry.totalScore;
  }
}

export function renderScatterView(container, state, result, { onOpenDetail }) {
  const { entries } = result;
  const xCfg = X_AXES.find((a) => a.id === state.scatterX) || X_AXES[0];
  const yCfg = Y_AXES.find((a) => a.id === state.scatterY) || Y_AXES[0];

  const controlsHtml = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Grafico 2D & Frontiera di Pareto</h1>
        <p class="view-subtitle">Individua subito i modelli ottimali: la linea tratteggiata unisce i modelli non dominati (massima qualità per quel costo o velocità).</p>
      </div>
    </div>

    <div class="chart-controls">
      <div class="field" style="min-width:210px;">
        <label>Asse X</label>
        <select id="sc-x-axis">
          ${X_AXES.map((a) => `<option value="${a.id}" ${a.id === xCfg.id ? 'selected' : ''}>${escapeHtml(a.label)}${a.isLog ? ' (scala log)' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="field" style="min-width:210px;">
        <label>Asse Y</label>
        <select id="sc-y-axis">
          ${Y_AXES.map((a) => `<option value="${a.id}" ${a.id === yCfg.id ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
        </select>
      </div>
    </div>
  `;

  if (entries.length === 0) {
    container.innerHTML = `${controlsHtml}<div class="empty-state"><h3>Nessun dato da visualizzare</h3><p>Modifica i filtri laterali per includere modelli nel grafico.</p></div>`;
    bindControls(container);
    return;
  }

  const W = 880;
  const H = 480;
  const PAD = { top: 28, right: 32, bottom: 58, left: 66 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const points = entries.map((e) => ({
    entry: e,
    x: getAxisVal(e, xCfg.id),
    y: getAxisVal(e, yCfg.id),
  }));

  const rawXMin = Math.min(...points.map((p) => p.x));
  const rawXMax = Math.max(...points.map((p) => p.x));
  const rawYMin = Math.min(...points.map((p) => p.y));
  const rawYMax = Math.max(...points.map((p) => p.y));

  let txMin = xCfg.isLog ? Math.log10(rawXMin) : rawXMin;
  let txMax = xCfg.isLog ? Math.log10(rawXMax) : rawXMax;
  if (Math.abs(txMax - txMin) < 1e-6) {
    txMin -= 0.5;
    txMax += 0.5;
  } else {
    const padX = (txMax - txMin) * 0.08;
    txMin -= padX;
    txMax += padX;
  }

  const yPad = Math.max(2, (rawYMax - rawYMin) * 0.12);
  const yMin = Math.max(0, Math.floor(rawYMin - yPad));
  const yMax = Math.min(100, Math.ceil(rawYMax + yPad));

  const mapX = (val) => {
    const tv = xCfg.isLog ? Math.log10(val) : val;
    return PAD.left + ((tv - txMin) / (txMax - txMin)) * innerW;
  };
  const mapY = (val) => {
    return PAD.top + (1 - (val - yMin) / Math.max(1, yMax - yMin)) * innerH;
  };

  const pareto = computeParetoFrontier(points, xCfg.lowerIsBetter, true);
  const paretoKeys = new Set(pareto.map((p) => p.entry.key));
  const paretoLinePoints = pareto.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.y).toFixed(1)}`).join(' ');

  // Ticks
  const xTicks = [];
  for (let i = 0; i <= 5; i += 1) {
    const t = txMin + ((txMax - txMin) * i) / 5;
    const raw = xCfg.isLog ? Math.pow(10, t) : t;
    xTicks.push({ pos: PAD.left + (innerW * i) / 5, label: xCfg.fmt(raw) });
  }
  const yTicks = [];
  for (let i = 0; i <= 5; i += 1) {
    const v = yMin + ((yMax - yMin) * i) / 5;
    yTicks.push({ pos: mapY(v), label: String(Math.round(v)) });
  }

  // Decide label visibility for Pareto + top 6 to avoid clutter
  const labelKeys = new Set([...paretoKeys, ...entries.slice(0, 5).map((e) => e.key)]);
  const radiusByLevel = { low: 6, medium: 7.5, high: 9, xhigh: 10.5 };

  // Basic non-overlapping label placement tracking
  const usedLabelBoxes = [];
  const labelSvg = points
    .filter((p) => labelKeys.has(p.entry.key) && points.length <= 45)
    .map((p) => {
      const cx = mapX(p.x);
      const cy = mapY(p.y);
      const shortName = p.entry.model.name.replace(/^(Claude|Gemini|GPT|DeepSeek|Meta)\s+/i, '');
      const text = state.reasoningLevel === 'all' ? `${shortName} (${p.entry.levelId})` : shortName;
      const boxW = text.length * 6.1 + 6;
      const boxH = 14;
      let lx = cx + 10;
      let anchor = 'start';
      if (lx + boxW > W - PAD.right) {
        lx = cx - 10;
        anchor = 'end';
      }
      const candidates = [cy - 6, cy + 14, cy - 18, cy + 26];
      let ly = candidates[0];
      for (const cyCand of candidates) {
        const x1 = anchor === 'start' ? lx : lx - boxW;
        const hit = usedLabelBoxes.some((b) => !(x1 + boxW < b.x1 || x1 > b.x2 || cyCand < b.y1 || cyCand - boxH > b.y2));
        if (!hit) {
          ly = cyCand;
          usedLabelBoxes.push({ x1, x2: x1 + boxW, y1: cyCand - boxH, y2: cyCand });
          break;
        }
      }
      return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" fill="var(--text-1)" font-size="11" font-weight="${paretoKeys.has(p.entry.key) ? 700 : 500}" pointer-events="none">${escapeHtml(text)}</text>`;
    })
    .join('');

  const activeProviders = Array.from(new Set(entries.map((e) => e.model.provider)))
    .map((id) => PROVIDER_MAP[id])
    .filter(Boolean);

  container.innerHTML = `
    ${controlsHtml}
    <div class="chart-card" id="sc-chart-card">
      <svg class="scatter-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafico scatter 2D dei modelli AI">
        <!-- Grid -->
        ${yTicks
          .map(
            (t) => `
            <line x1="${PAD.left}" y1="${t.pos.toFixed(1)}" x2="${W - PAD.right}" y2="${t.pos.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 4"/>
            <text x="${PAD.left - 10}" y="${(t.pos + 4).toFixed(1)}" text-anchor="end" fill="var(--text-2)" font-size="11" font-family="var(--font-mono)">${t.label}</text>`
          )
          .join('')}
        ${xTicks
          .map(
            (t) => `
            <line x1="${t.pos.toFixed(1)}" y1="${PAD.top}" x2="${t.pos.toFixed(1)}" y2="${H - PAD.bottom}" stroke="var(--border)" stroke-dasharray="3 4"/>
            <text x="${t.pos.toFixed(1)}" y="${H - PAD.bottom + 20}" text-anchor="middle" fill="var(--text-2)" font-size="11" font-family="var(--font-mono)">${escapeHtml(t.label)}</text>`
          )
          .join('')}

        <!-- Axes titles -->
        <text x="${PAD.left + innerW / 2}" y="${H - 14}" text-anchor="middle" fill="var(--text-1)" font-size="12" font-weight="700">
          ${escapeHtml(xCfg.label)} ${xCfg.lowerIsBetter ? '← migliore' : 'migliore →'}
        </text>
        <text x="18" y="${PAD.top + innerH / 2}" text-anchor="middle" fill="var(--text-1)" font-size="12" font-weight="700" transform="rotate(-90 18 ${PAD.top + innerH / 2})">
          ${escapeHtml(yCfg.label)} →
        </text>

        <!-- Pareto frontier -->
        ${pareto.length >= 2 ? `<polyline points="${paretoLinePoints}" fill="none" stroke="var(--gold)" stroke-width="2.2" stroke-dasharray="6 4" opacity="0.85" />` : ''}

        <!-- Points -->
        ${points
          .map((p) => {
            const prov = PROVIDER_MAP[p.entry.model.provider];
            const cx = mapX(p.x);
            const cy = mapY(p.y);
            const r = radiusByLevel[p.entry.levelId] || 7;
            const isPareto = paretoKeys.has(p.entry.key);
            return `
              <g class="scatter-node" data-sc-key="${escapeHtml(p.entry.key)}" style="cursor:pointer;">
                ${isPareto ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r + 4}" fill="none" stroke="var(--gold)" stroke-width="1.8" opacity="0.85"/>` : ''}
                <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${prov?.accent || '#4F8BFF'}" stroke="var(--bg-1)" stroke-width="2" opacity="0.92"/>
              </g>`;
          })
          .join('')}

        <!-- Labels -->
        ${labelSvg}
      </svg>

      <div id="sc-tooltip" class="scatter-tooltip" hidden></div>

      <div class="chart-legend">
        ${activeProviders
          .map((p) => `<span class="legend-item"><span class="prov-dot" style="--prov-color:${p.accent}"></span>${escapeHtml(p.shortName)}</span>`)
          .join('')}
        <span class="legend-item" style="margin-left:auto;"><span style="display:inline-block;width:16px;height:0;border-top:2px dashed var(--gold);"></span> Frontiera di Pareto (${pareto.length} ottimi)</span>
        <span class="legend-item">Dimensione punto = livello ragionamento</span>
      </div>
    </div>
  `;

  bindControls(container);

  const entryMap = new Map(entries.map((e) => [e.key, e]));
  const card = container.querySelector('#sc-chart-card');
  const tooltip = container.querySelector('#sc-tooltip');

  container.querySelectorAll('.scatter-node').forEach((node) => {
    const key = node.dataset.scKey;
    const entry = entryMap.get(key);
    if (!entry) return;

    node.addEventListener('mouseenter', (ev) => {
      const prov = PROVIDER_MAP[entry.model.provider];
      const isPareto = paretoKeys.has(key);
      tooltip.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">
          <strong style="color:var(--text-0);">${escapeHtml(entry.model.name)}</strong>
          <span class="level-pill ${entry.levelId}">${escapeHtml(entry.levelLabel)}</span>
        </div>
        <div style="font-size:11px;color:var(--text-2);margin-bottom:6px;">
          <span class="prov-dot" style="--prov-color:${prov?.accent || '#4F8BFF'};display:inline-block;vertical-align:middle;margin-right:4px;"></span>
          ${escapeHtml(prov?.company || entry.model.provider)} ${isPareto ? '· <strong style="color:var(--gold);">★ Frontiera di Pareto</strong>' : ''}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-family:var(--font-mono);font-size:11px;">
          <span>AInfo: <strong>${formatScore(entry.totalScore)}</strong></span>
          <span>Costo: <strong>${formatUsd(entry.metrics.taskCostUsd)}</strong></span>
          <span>TTFT: <strong>${formatLatency(entry.metrics.ttftSec)}</strong></span>
          <span>Speed: <strong>${Math.round(entry.metrics.tokensPerSec)} t/s</strong></span>
          <span>Rag.: <strong>${Math.round(entry.dimensionScores.reasoningDepth)}</strong></span>
          <span>Think: <strong>${formatTokens(entry.metrics.thinkingTokens)}</strong></span>
        </div>
      `;
      tooltip.hidden = false;
      positionTooltip(ev);
    });

    node.addEventListener('mousemove', positionTooltip);
    node.addEventListener('mouseleave', () => { tooltip.hidden = true; });
    node.addEventListener('click', () => onOpenDetail?.(key));
  });

  function positionTooltip(ev) {
    if (!card || !tooltip) return;
    const rect = card.getBoundingClientRect();
    let x = ev.clientX - rect.left + 14;
    let y = ev.clientY - rect.top - 10;
    if (x + 240 > rect.width) x = ev.clientX - rect.left - 245;
    if (y + 135 > rect.height) y = Math.max(8, ev.clientY - rect.top - 135);
    tooltip.style.left = `${Math.max(8, x)}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  }
}

function bindControls(container) {
  container.querySelector('#sc-x-axis')?.addEventListener('change', (e) => {
    patchState({ scatterX: e.target.value }, { sidebar: false, main: true, header: false });
  });
  container.querySelector('#sc-y-axis')?.addEventListener('change', (e) => {
    patchState({ scatterY: e.target.value }, { sidebar: false, main: true, header: false });
  });
}
