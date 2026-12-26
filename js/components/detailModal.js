import { LEVEL_ORDER, PROVIDER_MAP, REASONING_LEVEL_MAP, SIMPLE_PRESET_MAP } from '../data/presets.js';
import { computeEffectiveWeights, getActiveTaskProfile, scoreEntry } from '../engine/scoring.js';
import { toggleCompareId } from '../state/store.js';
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

export function openDetailModal(root, key, state, { onEditModel, onToast }) {
  const { modelId, levelId } = parseCompareKey(key);
  const model = state.models.find((m) => m.id === modelId);
  if (!model) return;

  const prov = PROVIDER_MAP[model.provider];
  const weights = computeEffectiveWeights(state);
  const taskSim = getActiveTaskProfile(state);
  const softMods = state.paramMode === 'simple'
    ? (SIMPLE_PRESET_MAP[state.simplePresetId]?.requiredModalities || [])
    : [];

  const focusLevel = model.levels?.[levelId] ? levelId : model.supportedLevels[0];
  const focusKey = compareEntryKey(model.id, focusLevel);
  const isPinned = state.compareIds.includes(focusKey);

  const levelRows = LEVEL_ORDER.map((lvl) => {
    if (!model.supportedLevels.includes(lvl) || !model.levels?.[lvl]) {
      return { lvl, entry: null };
    }
    return {
      lvl,
      entry: scoreEntry(model, lvl, weights, taskSim, { requestedLevel: lvl, softRequiredModalities: softMods }),
    };
  });

  const apiId = (model.openRouterIds && model.openRouterIds[0]) || model.id;

  root.innerHTML = `
    <div class="modal-overlay" id="dm-overlay" role="dialog" aria-modal="true" aria-label="Dettagli ${escapeHtml(model.name)}">
      <div class="modal-panel">
        <div class="modal-header">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="prov-dot" style="--prov-color:${prov?.accent || '#4F8BFF'}"></span>
              <span style="font-size:12px;font-weight:700;color:var(--text-2);">${escapeHtml(prov?.name || model.provider)}</span>
              <span class="meta-tag">${formatDateIt(model.releaseDate)}</span>
              ${model.status === 'superseded' ? '<span class="meta-tag is-warn">Superato</span>' : ''}
              ${model.openWeights ? '<span class="meta-tag is-open">Open-Weight</span>' : ''}
            </div>
            <h2 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;">${escapeHtml(model.name)}</h2>
          </div>
          <button type="button" class="icon-btn" id="dm-close" aria-label="Chiudi">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>

        <div class="modal-body">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
            <p style="margin:0;color:var(--text-1);font-size:13.5px;flex:1;min-width:240px;">${escapeHtml(model.summary || '')}</p>
            <button type="button" class="tiny-btn" id="dm-copy-id" title="Copia API ID">API ID: <code style="font-family:var(--font-mono);">${escapeHtml(apiId)}</code></button>
          </div>

          <div class="specs-grid">
            <div class="spec-card">
              <span>Input / 1M tok</span>
              <strong>${formatPricePer1M(model.pricing.inputPer1M)}</strong>
            </div>
            <div class="spec-card">
              <span>Output / 1M tok</span>
              <strong>${formatPricePer1M(model.pricing.outputPer1M)}</strong>
            </div>
            <div class="spec-card">
              <span>Cached Input / 1M</span>
              <strong>${model.promptCaching ? formatPricePer1M(model.pricing.cachedInputPer1M) : 'N/D'}</strong>
            </div>
            <div class="spec-card">
              <span>Contesto / Max Out</span>
              <strong>${formatTokens(model.contextWindow)} / ${formatTokens(model.maxOutput)}</strong>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px;color:var(--text-2);">
            <span><strong>Modalità:</strong> ${escapeHtml(model.modalities.map(modalityLabel).join(', '))}</span>
            <span>·</span>
            <span><strong>Prompt Caching:</strong> ${model.promptCaching ? 'Sì' : 'No'}</span>
            ${model.pricing.note ? `<span>·</span><span><strong>Note:</strong> ${escapeHtml(model.pricing.note)}</span>` : ''}
          </div>

          <div>
            <h3 style="margin:0 0 8px;font-size:14px;font-weight:700;">Progressione per livello di ragionamento (Task simulato: ${formatTokens(taskSim.inputTokens)} in / ${formatTokens(taskSim.outputTokens)} out)</h3>
            <div class="table-card">
              <div class="table-scroll">
                <table class="compare-table">
                  <thead>
                    <tr>
                      <th>Livello</th>
                      <th>AInfo Score</th>
                      <th>Ragionamento</th>
                      <th>Coding</th>
                      <th>TTFT</th>
                      <th>Tempo Totale</th>
                      <th>Thinking tok</th>
                      <th>Costo / Task</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${levelRows
                      .map(({ lvl, entry }) => {
                        const meta = REASONING_LEVEL_MAP[lvl];
                        if (!entry) {
                          return `
                            <tr style="opacity:0.55;">
                              <td><span class="level-pill ${lvl}">${escapeHtml(meta?.label || lvl)}</span></td>
                              <td colspan="7" style="font-size:12px;color:var(--text-3);">Livello non supportato nativamente da questo modello.</td>
                            </tr>`;
                        }
                        const isFocus = lvl === focusLevel;
                        return `
                          <tr style="${isFocus ? 'background:var(--accent-soft);' : ''}">
                            <td><span class="level-pill ${lvl}">${escapeHtml(meta?.label || lvl)}</span>${isFocus ? ' <span class="meta-tag">Sel.</span>' : ''}</td>
                            <td class="mono" style="font-weight:800;">${formatScore(entry.totalScore)}</td>
                            <td class="mono">${Math.round(entry.dimensionScores.reasoningDepth)}</td>
                            <td class="mono">${Math.round(entry.dimensionScores.coding)}</td>
                            <td class="mono">${formatLatency(entry.metrics.ttftSec)}</td>
                            <td class="mono">${formatLatency(entry.metrics.totalResponseSec)}</td>
                            <td class="mono">${formatTokens(entry.metrics.thinkingTokens)}</td>
                            <td class="mono" style="font-weight:700;">${formatUsd(entry.metrics.taskCostUsd)}</td>
                          </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          ${
            (model.strengths?.length || model.tradeoffs?.length)
              ? `
                <div class="pros-cons-grid">
                  <div class="pros-cons-card">
                    <h4 style="color:var(--success);">Punti di forza</h4>
                    <ul>${(model.strengths || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
                  </div>
                  <div class="pros-cons-card">
                    <h4 style="color:var(--warning);">Compromessi & Limiti</h4>
                    <ul>${(model.tradeoffs || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
                  </div>
                </div>`
              : ''
          }
        </div>

        <div class="modal-footer">
          ${onEditModel ? '<button type="button" class="action-btn" id="dm-edit">Modifica modello</button>' : ''}
          <button type="button" class="action-btn ${isPinned ? 'is-active' : 'is-primary'}" id="dm-compare">
            ${isPinned ? '✓ Rimuovi dal Confronto' : '+ Aggiungi al Confronto'}
          </button>
        </div>
      </div>
    </div>
  `;

  const close = () => { root.innerHTML = ''; };

  root.querySelector('#dm-close')?.addEventListener('click', close);
  root.querySelector('#dm-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'dm-overlay') close();
  });

  root.querySelector('#dm-copy-id')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(apiId);
      onToast?.(`API ID copiato: ${apiId}`, 'success');
    } catch {
      onToast?.(apiId, 'info');
    }
  });

  root.querySelector('#dm-compare')?.addEventListener('click', () => {
    const res = toggleCompareId(focusKey);
    if (res.limitHit) {
      onToast?.('Puoi confrontare al massimo 4 modelli.', 'warn');
      return;
    }
    onToast?.(res.added ? 'Aggiunto al Confronto.' : 'Rimosso dal Confronto.', res.added ? 'success' : 'info');
    openDetailModal(root, focusKey, state, { onEditModel, onToast });
  });

  root.querySelector('#dm-edit')?.addEventListener('click', () => {
    close();
    onEditModel?.(model.id);
  });
}
