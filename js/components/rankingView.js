import {
  DIMENSIONS,
  PROVIDER_MAP,
  REASONING_LEVEL_MAP,
  SIMPLE_PRESET_MAP,
  TIME_WINDOWS,
} from '../data/presets.js';
import { patchState, resetConstraints, toggleCompareId } from '../state/store.js';
import {
  escapeHtml,
  formatDateIt,
  formatLatency,
  formatScore,
  formatTokens,
  formatUsd,
} from '../utils/format.js';

export function renderRankingView(container, state, result, { onOpenDetail, onToast }) {
  const { entries, excludedForLevel, excludedByConstraints, effectiveWeights, taskSim } = result;

  const activePreset = SIMPLE_PRESET_MAP[state.simplePresetId];
  const levelLabel =
    state.reasoningLevel === 'all'
      ? 'Tutti i livelli'
      : REASONING_LEVEL_MAP[state.reasoningLevel]?.label || state.reasoningLevel;
  const twLabel = TIME_WINDOWS.find((t) => t.id === state.timeWindow)?.label || state.timeWindow;
  const modeLabel = state.paramMode === 'simple' ? activePreset?.name || 'Parametri Semplici' : 'Parametri Complessi (pesi personalizzati)';

  const topWeightedDims = [...DIMENSIONS]
    .sort((a, b) => (effectiveWeights[b.id] ?? 0) - (effectiveWeights[a.id] ?? 0))
    .slice(0, 3);

  const uniqueModelCount = new Set(entries.map((e) => e.model.id)).size;

  const headerHtml = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Classifica Modelli AI</h1>
        <p class="view-subtitle">Ordinati dal migliore al peggiore in base ai tuoi filtri, al costo reale per task e al livello di ragionamento.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="action-btn" id="rv-goto-matrix">Confronta tutti i livelli</button>
        <button type="button" class="action-btn" id="rv-goto-scatter">Grafico 2D</button>
      </div>
    </div>

    <div class="context-strip">
      <span class="ctx-pill"><strong>${entries.length}</strong> ${state.reasoningLevel === 'all' ? 'combinazioni' : 'modelli'}${state.reasoningLevel === 'all' ? ` (${uniqueModelCount} modelli unici)` : ''}</span>
      <span class="ctx-pill">Livello: <strong>${escapeHtml(levelLabel)}</strong></span>
      <span class="ctx-pill">Periodo: <strong>${escapeHtml(twLabel)}</strong></span>
      <span class="ctx-pill">Profilo: <strong>${escapeHtml(modeLabel)}</strong></span>
      <span class="ctx-pill">Simulazione: <strong>${formatTokens(taskSim.inputTokens)}</strong> in / <strong>${formatTokens(taskSim.outputTokens)}</strong> out (${Math.round(taskSim.cacheHitRatio * 100)}% cache)</span>
    </div>
  `;

  const excludedBanner =
    excludedForLevel.length > 0 && state.reasoningLevel !== 'all'
      ? `
        <div class="info-banner">
          <div>
            <strong>${excludedForLevel.length} ${excludedForLevel.length === 1 ? 'modello escluso' : 'modelli esclusi'}</strong> perché non supportano nativamente il livello <strong>${escapeHtml(levelLabel)}</strong>:
            ${escapeHtml(excludedForLevel.map((m) => m.name).join(', '))}.
          </div>
          <button type="button" class="action-btn" id="rv-include-fallback">Includi al livello max supportato</button>
        </div>`
      : '';

  if (entries.length === 0) {
    container.innerHTML = `
      ${headerHtml}
      ${excludedBanner}
      <div class="empty-state">
        <h3>Nessun modello soddisfa i filtri attuali</h3>
        <p>${excludedByConstraints > 0 ? `${excludedByConstraints} modelli sono stati esclusi dai vincoli rigidi o di budget.` : 'Prova ad ampliare il periodo temporale, cambiare livello di ragionamento o attivare altri provider.'}</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button type="button" class="action-btn is-primary" id="rv-reset-all-filters">Rimuovi vincoli e filtri</button>
          ${excludedForLevel.length > 0 ? `<button type="button" class="action-btn" id="rv-include-fallback-empty">Includi al livello max supportato</button>` : ''}
        </div>
      </div>
    `;
    container.querySelector('#rv-reset-all-filters')?.addEventListener('click', () => {
      resetConstraints();
      patchState({ timeWindow: '12m', includeFallbackLevel: true }, { sidebar: true, main: true, header: false });
    });
    container.querySelector('#rv-include-fallback')?.addEventListener('click', () => {
      patchState({ includeFallbackLevel: true }, { sidebar: true, main: true, header: false });
    });
    container.querySelector('#rv-include-fallback-empty')?.addEventListener('click', () => {
      patchState({ includeFallbackLevel: true }, { sidebar: true, main: true, header: false });
    });
    bindHeaderNav(container);
    return;
  }

  const podiumEntries = entries.length >= 2 ? entries.slice(0, 3) : [];
  const podiumHtml =
    podiumEntries.length > 0
      ? `
        <div class="podium-grid">
          ${podiumEntries
            .map((entry) => {
              const prov = PROVIDER_MAP[entry.model.provider];
              const isPinned = state.compareIds.includes(entry.key);
              const medalLabel = entry.rank === 1 ? '🥇 #1 Migliore scelta' : entry.rank === 2 ? '🥈 #2 Ottima alternativa' : '🥉 #3 Sul podio';
              return `
                <article class="podium-card rank-${entry.rank}" data-open-key="${escapeHtml(entry.key)}">
                  <div class="podium-top">
                    <span class="rank-medal">${medalLabel}</span>
                    <div class="score-circle">
                      <strong>${formatScore(entry.totalScore)}</strong>
                      <span>/ 100</span>
                    </div>
                  </div>
                  <div class="podium-model">
                    <h3 class="podium-model-name">${escapeHtml(entry.model.name)}</h3>
                    <div class="podium-provider-line">
                      <span class="prov-dot" style="--prov-color:${prov?.accent || '#4F8BFF'}"></span>
                      <span>${escapeHtml(prov?.shortName || entry.model.provider)}</span>
                      <span class="level-pill ${entry.levelId}">${escapeHtml(entry.levelLabel)}</span>
                      ${entry.isFallbackLevel ? `<span class="meta-tag is-warn">Max supportato</span>` : ''}
                      ${entry.model.status === 'superseded' ? `<span class="meta-tag is-warn">Superato</span>` : ''}
                    </div>
                  </div>
                  <div class="podium-metrics">
                    <div class="pm-box">
                      <div class="pm-label">Costo reale / task</div>
                      <div class="pm-val">${formatUsd(entry.metrics.taskCostUsd)}</div>
                    </div>
                    <div class="pm-box">
                      <div class="pm-label">Latenza TTFT</div>
                      <div class="pm-val">${formatLatency(entry.metrics.ttftSec)}</div>
                    </div>
                    <div class="pm-box">
                      <div class="pm-label">Ragionamento</div>
                      <div class="pm-val">${Math.round(entry.dimensionScores.reasoningDepth)} / 100</div>
                    </div>
                    <div class="pm-box">
                      <div class="pm-label">Thinking tok stimati</div>
                      <div class="pm-val">${formatTokens(entry.metrics.thinkingTokens)}</div>
                    </div>
                  </div>
                  <div class="podium-reason">${escapeHtml(entry.reasonSummary)}</div>
                  <div class="podium-actions">
                    <button type="button" class="action-btn ${isPinned ? 'is-active' : ''}" data-compare-toggle="${escapeHtml(entry.key)}">
                      ${isPinned ? '✓ Nel confronto' : '+ Confronta'}
                    </button>
                    <button type="button" class="action-btn" data-detail-key="${escapeHtml(entry.key)}">Dettagli</button>
                  </div>
                </article>`;
            })
            .join('')}
        </div>`
      : '';

  const listHtml = `
    <div class="section-head">
      <h2>Classifica completa (dal migliore al peggiore)</h2>
      <span class="sb-hint">Clicca su un modello per vedere l’evoluzione Low → Medium → High → xHigh</span>
    </div>
    <div class="rank-list">
      ${entries
        .map((entry) => {
          const prov = PROVIDER_MAP[entry.model.provider];
          const isPinned = state.compareIds.includes(entry.key);
          const deltaStr = entry.rank === 1 ? 'Leader' : `${entry.deltaFromBest.toFixed(1)} pt`;
          return `
            <div class="rank-card rank-${entry.rank}">
              <div class="rank-num">#${entry.rank}</div>
              <div class="rc-info">
                <div class="rc-title-row">
                  <span class="prov-dot" style="--prov-color:${prov?.accent || '#4F8BFF'}"></span>
                  <span class="rc-name" data-detail-key="${escapeHtml(entry.key)}">${escapeHtml(entry.model.name)}</span>
                  <span class="level-pill ${entry.levelId}">${escapeHtml(entry.levelLabel)}</span>
                  ${entry.isFallbackLevel ? `<span class="meta-tag is-warn">Max: ${escapeHtml(entry.levelLabel)}</span>` : ''}
                  ${entry.model.status === 'superseded' ? `<span class="meta-tag is-warn">Superato</span>` : ''}
                  ${entry.model.openWeights ? `<span class="meta-tag is-open">Open</span>` : ''}
                </div>
                <div class="rc-meta">
                  <span>${escapeHtml(prov?.company || entry.model.provider)}</span>
                  <span>·</span>
                  <span>Rilascio: ${formatDateIt(entry.model.releaseDate)}</span>
                  <span>·</span>
                  <span>Contesto: ${formatTokens(entry.model.contextWindow)}</span>
                  ${entry.model.modalities.includes('audio') && entry.model.modalities.includes('video') ? '<span>·</span><span>Audio/Video</span>' : ''}
                </div>
              </div>
              <div class="rc-score">
                <span class="rc-score-val">${formatScore(entry.totalScore)}</span>
                <span class="rc-delta">${escapeHtml(deltaStr)}</span>
              </div>
              <div class="rc-bars">
                ${topWeightedDims
                  .map((dim) => {
                    const val = Math.round(entry.dimensionScores[dim.id]);
                    return `
                      <div class="mini-bar-row" title="${escapeHtml(dim.label)} (peso ${Math.round((effectiveWeights[dim.id] ?? 0) * 100)}%)">
                        <span>${escapeHtml(dim.shortLabel)}</span>
                        <div class="mini-bar-track">
                          <div class="mini-bar-fill" style="width:${val}%;background:${dim.color}"></div>
                        </div>
                        <span class="mini-bar-num">${val}</span>
                      </div>`;
                  })
                  .join('')}
              </div>
              <div class="rc-metrics">
                <div class="rc-metric-item">
                  <span>Costo task</span>
                  <strong>${formatUsd(entry.metrics.taskCostUsd)}</strong>
                </div>
                <div class="rc-metric-item">
                  <span>TTFT</span>
                  <strong>${formatLatency(entry.metrics.ttftSec)}</strong>
                </div>
                <div class="rc-metric-item">
                  <span>Velocità</span>
                  <strong>${Math.round(entry.metrics.tokensPerSec)} tok/s</strong>
                </div>
                <div class="rc-metric-item">
                  <span>Thinking tok</span>
                  <strong>${formatTokens(entry.metrics.thinkingTokens)}</strong>
                </div>
              </div>
              <div class="rc-actions">
                <button type="button" class="action-btn ${isPinned ? 'is-active' : ''}" data-compare-toggle="${escapeHtml(entry.key)}">
                  ${isPinned ? '✓ Confronto' : '+ Confronta'}
                </button>
                <button type="button" class="action-btn" data-detail-key="${escapeHtml(entry.key)}">Dettagli</button>
              </div>
            </div>`;
        })
        .join('')}
    </div>
  `;

  container.innerHTML = `${headerHtml}${excludedBanner}${podiumHtml}${listHtml}`;

  bindHeaderNav(container);
  container.querySelector('#rv-include-fallback')?.addEventListener('click', () => {
    patchState({ includeFallbackLevel: true }, { sidebar: true, main: true, header: false });
  });

  container.querySelectorAll('[data-compare-toggle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const res = toggleCompareId(btn.dataset.compareToggle);
      if (res.limitHit) {
        onToast?.('Puoi confrontare fino a 4 modelli contemporaneamente.', 'warn');
      } else if (res.added) {
        onToast?.('Aggiunto alla vista Confronto.', 'success');
      }
    });
  });

  container.querySelectorAll('[data-detail-key]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenDetail?.(el.dataset.detailKey);
    });
  });

  container.querySelectorAll('.podium-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      onOpenDetail?.(card.dataset.openKey);
    });
  });
}

function bindHeaderNav(container) {
  container.querySelector('#rv-goto-matrix')?.addEventListener('click', () => {
    patchState({ activeView: 'matrix' }, { sidebar: false, main: true, header: true });
  });
  container.querySelector('#rv-goto-scatter')?.addEventListener('click', () => {
    patchState({ activeView: 'scatter' }, { sidebar: false, main: true, header: true });
  });
}
