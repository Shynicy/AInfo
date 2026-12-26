import { CURATED_MODELS } from '../data/models.js';
import { LEVEL_ORDER, PROVIDERS, REASONING_LEVEL_MAP } from '../data/presets.js';
import { syncFromOpenRouter } from '../engine/sync.js';
import {
  deleteModel,
  getState,
  replaceAllModels,
  resetAllModelsToCurated,
  resetModelToCurated,
  setSyncInfo,
  upsertModel,
} from '../state/store.js';
import { escapeHtml, formatPricePer1M, formatRelativeTime, formatTokens } from '../utils/format.js';

function createBlankModel() {
  return {
    id: `custom-${Date.now()}`,
    openRouterIds: [],
    name: 'Nuovo Modello AI',
    provider: 'anthropic',
    family: 'Custom',
    releaseDate: new Date().toISOString().slice(0, 10),
    status: 'active',
    contextWindow: 1000000,
    maxOutput: 65536,
    openWeights: false,
    modalities: ['text', 'image'],
    promptCaching: true,
    pricing: { inputPer1M: 2.0, outputPer1M: 10.0, cachedInputPer1M: 0.2, note: 'Modello personalizzato' },
    supportedLevels: ['low', 'medium', 'high'],
    defaultLevel: 'medium',
    summary: 'Modello aggiunto manualmente in AInfo.',
    strengths: [],
    tradeoffs: [],
    source: 'custom',
    levels: {
      low: { reasoningDepth: 75, coding: 76, generalQuality: 80, ttftSec: 0.6, tokensPerSec: 120, thinkingMultiplier: 0.3 },
      medium: { reasoningDepth: 82, coding: 83, generalQuality: 85, ttftSec: 1.5, tokensPerSec: 110, thinkingMultiplier: 0.85 },
      high: { reasoningDepth: 88, coding: 89, generalQuality: 90, ttftSec: 4.5, tokensPerSec: 95, thinkingMultiplier: 1.8 },
      xhigh: { reasoningDepth: 92, coding: 92, generalQuality: 92, ttftSec: 10.5, tokensPerSec: 85, thinkingMultiplier: 3.1 },
    },
  };
}

export function openEditorModal(root, initialOptions = {}, { onToast }) {
  let activeTab = initialOptions.tab || 'edit'; // 'edit' | 'json' | 'sync'
  const currentState = getState();
  let selectedModelId = initialOptions.modelId || currentState.models[0]?.id || '';
  let draftModel = structuredClone(
    currentState.models.find((m) => m.id === selectedModelId) || createBlankModel()
  );
  let isNew = !currentState.models.some((m) => m.id === draftModel.id);

  function render() {
    const state = getState();
    const isCurated = CURATED_MODELS.some((m) => m.id === draftModel.id);

    root.innerHTML = `
      <div class="modal-overlay" id="em-overlay" role="dialog" aria-modal="true" aria-label="Gestione Modelli AInfo">
        <div class="modal-panel">
          <div class="modal-header">
            <div>
              <h2 style="margin:0;font-size:20px;font-weight:800;">Gestisci Modelli & Dati</h2>
              <div style="font-size:12px;color:var(--text-2);margin-top:2px;">
                ${state.models.length} modelli nel catalogo · Ultimo sync: ${escapeHtml(formatRelativeTime(state.lastSyncInfo?.fetchedAt))}
              </div>
            </div>
            <button type="button" class="icon-btn" id="em-close" aria-label="Chiudi">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>

          <div class="modal-body">
            <div class="editor-tabs">
              <button type="button" class="filter-pill ${activeTab === 'edit' ? 'is-active' : ''}" data-em-tab="edit">Editor Modelli</button>
              <button type="button" class="filter-pill ${activeTab === 'json' ? 'is-active' : ''}" data-em-tab="json">Import / Export JSON</button>
              <button type="button" class="filter-pill ${activeTab === 'sync' ? 'is-active' : ''}" data-em-tab="sync">Sync Live (OpenRouter)</button>
            </div>

            ${activeTab === 'edit' ? renderEditTab(state, isCurated) : activeTab === 'json' ? renderJsonTab(state) : renderSyncTab(state)}
          </div>
        </div>
      </div>
    `;

    bindEvents();
  }

  function renderEditTab(state, isCurated) {
    return `
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;">
        <div class="field" style="flex:1;min-width:220px;">
          <label>Seleziona modello da modificare</label>
          <select id="em-model-select">
            ${isNew ? `<option value="${escapeHtml(draftModel.id)}" selected>+ ${escapeHtml(draftModel.name)} (nuovo)</option>` : ''}
            ${state.models.map((m) => `<option value="${escapeHtml(m.id)}" ${!isNew && m.id === draftModel.id ? 'selected' : ''}>${escapeHtml(m.name)} (${escapeHtml(m.provider)})</option>`).join('')}
          </select>
        </div>
        <button type="button" class="action-btn is-primary" id="em-new-model">+ Nuovo Modello</button>
        <button type="button" class="action-btn" id="em-reset-all">Ripristina catalogo 2026</button>
      </div>

      <form id="em-form" style="display:flex;flex-direction:column;gap:14px;">
        <div class="editor-grid-3">
          <div class="field">
            <label>Nome modello</label>
            <input type="text" id="ef-name" required value="${escapeHtml(draftModel.name)}" />
          </div>
          <div class="field">
            <label>Provider</label>
            <select id="ef-provider">
              ${PROVIDERS.map((p) => `<option value="${p.id}" ${draftModel.provider === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Data rilascio</label>
            <input type="date" id="ef-date" required value="${escapeHtml(draftModel.releaseDate)}" />
          </div>
        </div>

        <div class="editor-grid-4">
          <div class="field">
            <label>Input ($/1M tok)</label>
            <input type="number" step="0.01" min="0" id="ef-in" value="${draftModel.pricing.inputPer1M}" />
          </div>
          <div class="field">
            <label>Output ($/1M tok)</label>
            <input type="number" step="0.01" min="0" id="ef-out" value="${draftModel.pricing.outputPer1M}" />
          </div>
          <div class="field">
            <label>Cached In ($/1M)</label>
            <input type="number" step="0.001" min="0" id="ef-cached" value="${draftModel.pricing.cachedInputPer1M}" />
          </div>
          <div class="field">
            <label>Contesto (token)</label>
            <input type="number" step="1000" min="4096" id="ef-ctx" value="${draftModel.contextWindow}" />
          </div>
        </div>

        <div class="editor-grid-3">
          <div class="field">
            <label>OpenRouter / API ID</label>
            <input type="text" id="ef-orid" placeholder="es. anthropic/claude-opus-5.6" value="${escapeHtml((draftModel.openRouterIds || [])[0] || '')}" />
          </div>
          <div class="field">
            <label>Max Output (token)</label>
            <input type="number" step="1024" min="1024" id="ef-maxout" value="${draftModel.maxOutput}" />
          </div>
          <div class="field">
            <label>Stato</label>
            <select id="ef-status">
              <option value="active" ${draftModel.status !== 'superseded' ? 'selected' : ''}>Attivo</option>
              <option value="superseded" ${draftModel.status === 'superseded' ? 'selected' : ''}>Superato</option>
            </select>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:14px;">
          <label class="checkbox-row"><input type="checkbox" id="ef-caching" ${draftModel.promptCaching ? 'checked' : ''} /><span>Prompt Caching</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ef-open" ${draftModel.openWeights ? 'checked' : ''} /><span>Open-Weight</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ef-mod-image" ${draftModel.modalities.includes('image') ? 'checked' : ''} /><span>Immagini</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ef-mod-audio" ${draftModel.modalities.includes('audio') ? 'checked' : ''} /><span>Audio</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ef-mod-video" ${draftModel.modalities.includes('video') ? 'checked' : ''} /><span>Video</span></label>
        </div>

        <div class="field">
          <label>Descrizione breve</label>
          <input type="text" id="ef-summary" value="${escapeHtml(draftModel.summary || '')}" />
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;">
          <span class="sb-label">Parametri per livello di ragionamento</span>
          ${LEVEL_ORDER.map((lvl) => {
            const supported = draftModel.supportedLevels.includes(lvl);
            const lvData = draftModel.levels?.[lvl] || { reasoningDepth: 80, coding: 80, generalQuality: 82, ttftSec: 2, tokensPerSec: 100, thinkingMultiplier: 1 };
            return `
              <div class="level-editor-card">
                <div style="display:flex;align-items:center;justify-content:space-between;">
                  <label class="checkbox-row">
                    <input type="checkbox" data-lv-enable="${lvl}" ${supported ? 'checked' : ''} />
                    <span class="level-pill ${lvl}">${escapeHtml(REASONING_LEVEL_MAP[lvl].label)}</span>
                  </label>
                </div>
                <div class="editor-grid-3" data-lv-fields="${lvl}" style="${supported ? '' : 'opacity:0.45;pointer-events:none;'}">
                  <div class="field"><label>Ragionamento (0-100)</label><input type="number" min="0" max="100" data-lv-field="${lvl}.reasoningDepth" value="${lvData.reasoningDepth}" /></div>
                  <div class="field"><label>Coding (0-100)</label><input type="number" min="0" max="100" data-lv-field="${lvl}.coding" value="${lvData.coding}" /></div>
                  <div class="field"><label>Qualità gen. (0-100)</label><input type="number" min="0" max="100" data-lv-field="${lvl}.generalQuality" value="${lvData.generalQuality}" /></div>
                  <div class="field"><label>TTFT (secondi)</label><input type="number" step="0.05" min="0.05" data-lv-field="${lvl}.ttftSec" value="${lvData.ttftSec}" /></div>
                  <div class="field"><label>Velocità (tok/s)</label><input type="number" step="1" min="5" data-lv-field="${lvl}.tokensPerSec" value="${lvData.tokensPerSec}" /></div>
                  <div class="field"><label>Moltiplicatore thinking</label><input type="number" step="0.05" min="0" data-lv-field="${lvl}.thinkingMultiplier" value="${lvData.thinkingMultiplier}" /></div>
                </div>
              </div>`;
          }).join('')}
        </div>

        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;padding-top:6px;">
          <div style="display:flex;gap:8px;">
            ${!isNew ? `<button type="button" class="action-btn is-danger" id="em-delete">Elimina</button>` : ''}
            ${!isNew && isCurated ? `<button type="button" class="action-btn" id="em-reset-one">Ripristina default</button>` : ''}
          </div>
          <button type="submit" class="action-btn is-primary">Salva modello</button>
        </div>
      </form>
    `;
  }

  function renderJsonTab(state) {
    return `
      <p style="margin:0;color:var(--text-1);font-size:13px;">Esporta l’intero catalogo in JSON per fare backup o importa un file personalizzato di modelli.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="action-btn is-primary" id="em-download-json">Scarica ainfo-models.json</button>
        <button type="button" class="action-btn" id="em-import-json">Importa JSON dal campo sotto</button>
      </div>
      <textarea id="em-json-area" class="code-textarea" spellcheck="false">${escapeHtml(JSON.stringify(state.models, null, 2))}</textarea>
    `;
  }

  function renderSyncTab(state) {
    const rep = state.lastSyncReport;
    return `
      <div class="panel-card">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
          <div>
            <div style="font-weight:700;font-size:14px;">Sincronizzazione prezzi e contesti da OpenRouter</div>
            <div style="font-size:12px;color:var(--text-2);margin-top:2px;">
              Aggiorna automaticamente prezzi Input/Output e finestra contesto senza sovrascrivere i benchmark per livello di ragionamento.
            </div>
          </div>
          <button type="button" class="action-btn is-primary" id="em-run-sync" ${state.isSyncing ? 'disabled' : ''}>
            ${state.isSyncing ? 'Sincronizzazione…' : 'Avvia Sync Live'}
          </button>
        </div>
      </div>

      ${
        rep
          ? rep.error
            ? `<div class="info-banner" style="border-color:rgba(244,63,94,0.4);background:var(--danger-soft);"><div><strong>Errore sync:</strong> ${escapeHtml(rep.error)}</div></div>`
            : `
              <div class="specs-grid">
                <div class="spec-card"><span>Origine</span><strong>${rep.source === 'proxy' ? 'Proxy locale' : 'Diretta'}</strong></div>
                <div class="spec-card"><span>Modelli remoti</span><strong>${rep.remoteCount}</strong></div>
                <div class="spec-card"><span>Corrispondenze</span><strong>${rep.matchedCount}</strong></div>
                <div class="spec-card"><span>Aggiornati</span><strong>${rep.changes.length}</strong></div>
              </div>
              ${
                rep.changes.length > 0
                  ? `<div class="panel-card"><strong>Modifiche applicate:</strong><ul style="margin:0;padding-left:18px;font-size:12px;">${rep.changes.map((c) => `<li><strong>${escapeHtml(c.modelName)}</strong>: ${escapeHtml(c.diffs.join(' · '))}</li>`).join('')}</ul></div>`
                  : `<div class="sb-hint">Tutti i modelli corrispondenti erano già allineati con OpenRouter.</div>`
              }
              ${
                rep.discovered?.length
                  ? `
                    <div>
                      <h4 style="margin:0 0 8px;font-size:13px;">Nuovi modelli recenti trovati su OpenRouter</h4>
                      <div style="display:flex;flex-direction:column;gap:6px;">
                        ${rep.discovered
                          .map(
                            (d, idx) => `
                            <div class="panel-card" style="flex-direction:row;align-items:center;justify-content:space-between;">
                              <div>
                                <strong>${escapeHtml(d.name)}</strong>
                                <div style="font-size:11.5px;color:var(--text-2);">${escapeHtml(d.openRouterId)} · ${formatPricePer1M(d.inputPer1M)}/${formatPricePer1M(d.outputPer1M)} · ${formatTokens(d.contextWindow)}</div>
                              </div>
                              <button type="button" class="tiny-btn is-primary" data-import-discovered="${idx}">Importa</button>
                            </div>`
                          )
                          .join('')}
                      </div>
                    </div>`
                  : ''
              }`
          : `<div class="sb-hint">Nessuna sincronizzazione eseguita in questa sessione. Clicca su “Avvia Sync Live” per verificare aggiornamenti online.</div>`
      }
    `;
  }

  function bindEvents() {
    const close = () => { root.innerHTML = ''; };
    root.querySelector('#em-close')?.addEventListener('click', close);
    root.querySelector('#em-overlay')?.addEventListener('click', (e) => {
      if (e.target.id === 'em-overlay') close();
    });

    root.querySelectorAll('[data-em-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.emTab;
        render();
      });
    });

    // Edit tab
    root.querySelector('#em-model-select')?.addEventListener('change', (e) => {
      const m = getState().models.find((x) => x.id === e.target.value);
      if (m) {
        draftModel = structuredClone(m);
        selectedModelId = m.id;
        isNew = false;
        render();
      }
    });

    root.querySelector('#em-new-model')?.addEventListener('click', () => {
      draftModel = createBlankModel();
      selectedModelId = draftModel.id;
      isNew = true;
      render();
    });

    root.querySelector('#em-reset-all')?.addEventListener('click', () => {
      if (!window.confirm('Ripristinare tutti i modelli al dataset curato 2026?')) return;
      resetAllModelsToCurated();
      draftModel = structuredClone(getState().models[0]);
      selectedModelId = draftModel.id;
      isNew = false;
      onToast?.('Catalogo ripristinato ai default 2026.', 'success');
      render();
    });

    root.querySelectorAll('[data-lv-enable]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const lvl = cb.dataset.lvEnable;
        const fields = root.querySelector(`[data-lv-fields="${lvl}"]`);
        if (fields) {
          fields.style.opacity = e.target.checked ? '1' : '0.45';
          fields.style.pointerEvents = e.target.checked ? 'auto' : 'none';
        }
      });
    });

    root.querySelector('#em-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = root.querySelector('#ef-name').value.trim();
      const provider = root.querySelector('#ef-provider').value;
      const releaseDate = root.querySelector('#ef-date').value;
      const inputPer1M = Math.max(0, Number(root.querySelector('#ef-in').value || 0));
      const outputPer1M = Math.max(0, Number(root.querySelector('#ef-out').value || 0));
      const cachedInputPer1M = Math.max(0, Number(root.querySelector('#ef-cached').value || 0));
      const contextWindow = Math.max(4096, Number(root.querySelector('#ef-ctx').value || 128000));
      const maxOutput = Math.max(1024, Number(root.querySelector('#ef-maxout').value || 16384));
      const status = root.querySelector('#ef-status').value;
      const orId = root.querySelector('#ef-orid').value.trim();
      const summary = root.querySelector('#ef-summary').value.trim();
      const promptCaching = root.querySelector('#ef-caching').checked;
      const openWeights = root.querySelector('#ef-open').checked;

      const modalities = ['text'];
      if (root.querySelector('#ef-mod-image').checked) modalities.push('image');
      if (root.querySelector('#ef-mod-audio').checked) modalities.push('audio');
      if (root.querySelector('#ef-mod-video').checked) modalities.push('video');

      const supportedLevels = [];
      const levels = {};
      for (const lvl of LEVEL_ORDER) {
        const enabled = root.querySelector(`[data-lv-enable="${lvl}"]`).checked;
        if (!enabled) continue;
        supportedLevels.push(lvl);
        levels[lvl] = {
          reasoningDepth: Math.max(0, Math.min(100, Number(root.querySelector(`[data-lv-field="${lvl}.reasoningDepth"]`).value || 70))),
          coding: Math.max(0, Math.min(100, Number(root.querySelector(`[data-lv-field="${lvl}.coding"]`).value || 70))),
          generalQuality: Math.max(0, Math.min(100, Number(root.querySelector(`[data-lv-field="${lvl}.generalQuality"]`).value || 75))),
          ttftSec: Math.max(0.05, Number(root.querySelector(`[data-lv-field="${lvl}.ttftSec"]`).value || 1)),
          tokensPerSec: Math.max(5, Number(root.querySelector(`[data-lv-field="${lvl}.tokensPerSec"]`).value || 90)),
          thinkingMultiplier: Math.max(0, Number(root.querySelector(`[data-lv-field="${lvl}.thinkingMultiplier"]`).value || 0)),
        };
      }

      if (supportedLevels.length === 0) {
        onToast?.('Attiva almeno un livello di ragionamento.', 'warn');
        return;
      }

      const saved = {
        ...draftModel,
        name,
        provider,
        releaseDate,
        status,
        contextWindow,
        maxOutput,
        promptCaching,
        openWeights,
        modalities,
        summary,
        openRouterIds: orId ? [orId] : draftModel.openRouterIds || [],
        pricing: {
          ...draftModel.pricing,
          inputPer1M,
          outputPer1M,
          cachedInputPer1M,
        },
        supportedLevels,
        defaultLevel: supportedLevels.includes(draftModel.defaultLevel) ? draftModel.defaultLevel : supportedLevels[0],
        levels,
        source: isNew ? 'custom' : 'edited',
      };

      upsertModel(saved);
      draftModel = structuredClone(saved);
      isNew = false;
      onToast?.(`Modello “${saved.name}” salvato.`, 'success');
      render();
    });

    root.querySelector('#em-delete')?.addEventListener('click', () => {
      if (!window.confirm(`Eliminare “${draftModel.name}” dal catalogo locale?`)) return;
      deleteModel(draftModel.id);
      const next = getState().models[0];
      draftModel = next ? structuredClone(next) : createBlankModel();
      isNew = !next;
      onToast?.('Modello eliminato.', 'info');
      render();
    });

    root.querySelector('#em-reset-one')?.addEventListener('click', () => {
      if (resetModelToCurated(draftModel.id)) {
        draftModel = structuredClone(getState().models.find((m) => m.id === draftModel.id));
        onToast?.('Modello ripristinato al valore curato 2026.', 'success');
        render();
      }
    });

    // JSON tab
    root.querySelector('#em-download-json')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(getState().models, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ainfo-models.json';
      a.click();
      URL.revokeObjectURL(url);
      onToast?.('Catalogo esportato in ainfo-models.json.', 'success');
    });

    root.querySelector('#em-import-json')?.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(root.querySelector('#em-json-area').value);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          throw new Error('Il JSON deve essere un array non vuoto di modelli.');
        }
        for (const m of parsed) {
          if (!m.id || !m.name || !m.provider || !m.pricing || !m.levels) {
            throw new Error(`Modello non valido: ${m?.name || m?.id || 'sconosciuto'}`);
          }
        }
        replaceAllModels(parsed);
        draftModel = structuredClone(parsed[0]);
        isNew = false;
        onToast?.(`Importati ${parsed.length} modelli con successo.`, 'success');
        render();
      } catch (err) {
        onToast?.(`Errore import JSON: ${err.message}`, 'error');
      }
    });

    // Sync tab
    root.querySelector('#em-run-sync')?.addEventListener('click', async () => {
      const st = getState();
      st.isSyncing = true;
      render();
      try {
        const report = await syncFromOpenRouter(st.models);
        replaceAllModels(report.updatedModels);
        setSyncInfo({ fetchedAt: report.fetchedAt, matchedCount: report.matchedCount, source: report.source }, report);
        onToast?.(`Sync completato: ${report.matchedCount} modelli verificati, ${report.changes.length} aggiornati.`, 'success');
      } catch (err) {
        setSyncInfo(st.lastSyncInfo, { error: err.message });
        onToast?.(`Sync fallito: ${err.message}`, 'error');
      } finally {
        getState().isSyncing = false;
        render();
      }
    });

    root.querySelectorAll('[data-import-discovered]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = getState().lastSyncReport?.discovered?.[Number(btn.dataset.importDiscovered)];
        if (!d) return;
        const imported = {
          id: d.id,
          openRouterIds: [d.openRouterId],
          name: d.name,
          provider: d.provider,
          family: d.provider,
          releaseDate: d.releaseDate,
          status: 'active',
          contextWindow: d.contextWindow,
          maxOutput: d.maxOutput,
          openWeights: false,
          modalities: ['text', 'image'],
          promptCaching: true,
          pricing: { inputPer1M: d.inputPer1M, outputPer1M: d.outputPer1M, cachedInputPer1M: d.inputPer1M * 0.1, note: 'Importato da OpenRouter (benchmark stimati da rifinire)' },
          supportedLevels: ['low', 'medium', 'high'],
          defaultLevel: 'medium',
          summary: 'Modello importato da OpenRouter Live Sync. Puoi affinare i benchmark nell’Editor Modelli.',
          strengths: ['Importato dal catalogo live OpenRouter'],
          tradeoffs: ['Punteggi per livello iniziali stimati'],
          source: 'openrouter',
          levels: {
            low: { reasoningDepth: 76, coding: 78, generalQuality: 81, ttftSec: 0.7, tokensPerSec: 120, thinkingMultiplier: 0.3 },
            medium: { reasoningDepth: 82, coding: 84, generalQuality: 86, ttftSec: 1.8, tokensPerSec: 105, thinkingMultiplier: 0.85 },
            high: { reasoningDepth: 87, coding: 89, generalQuality: 90, ttftSec: 4.8, tokensPerSec: 92, thinkingMultiplier: 1.8 },
          },
        };
        upsertModel(imported);
        onToast?.(`Importato “${imported.name}”. Puoi rifinirne i punteggi nell’Editor.`, 'success');
        activeTab = 'edit';
        draftModel = structuredClone(imported);
        isNew = false;
        render();
      });
    });
  }

  render();
}
