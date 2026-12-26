import {
  DIMENSIONS,
  PROVIDERS,
  REASONING_LEVELS,
  REASONING_LEVEL_MAP,
  SIMPLE_PRESETS,
  SIMPLE_PRESET_MAP,
  TIME_WINDOWS,
} from '../data/presets.js';
import {
  applySavedPreset,
  deleteSavedPreset,
  patchState,
  resetConstraints,
  resetWeights,
  saveCurrentPreset,
  selectSimplePreset,
  setComplexWeight,
  setConstraint,
  setTaskSimField,
  switchParamMode,
  toggleProvider,
} from '../state/store.js';
import { escapeHtml, formatTokens } from '../utils/format.js';

function presetIconSvg(icon) {
  const icons = {
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>',
    code: '<polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline>',
    brain: '<path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"></path><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"></path>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="17" x2="13" y2="17"></line>',
    pen: '<path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>',
  };
  return `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[icon] || icons.bolt}</svg>`;
}

export function renderSidebar(container, state, { onToast, onCloseMobile }) {
  const primaryProviders = PROVIDERS.filter((p) => p.primary);
  const secondaryProviders = PROVIDERS.filter((p) => !p.primary);
  const activeLevelMeta = REASONING_LEVEL_MAP[state.reasoningLevel];
  const activePreset = SIMPLE_PRESET_MAP[state.simplePresetId] || SIMPLE_PRESETS[0];

  const activeWeightSum = Object.values(state.complexWeights).reduce((a, b) => a + Number(b || 0), 0) || 1;
  const activeConstraintsCount = Object.entries(state.constraints).filter(([, v]) => {
    if (typeof v === 'boolean') return v;
    return v !== null && v !== '';
  }).length;

  const balanceVal = Number(state.speedVsIntelligence ?? 0);
  const balanceText =
    balanceVal < -12
      ? `Priorità Velocità / Costo (${balanceVal})`
      : balanceVal > 12
        ? `Priorità Intelligenza (+${balanceVal})`
        : 'Bilanciato (0)';

  container.innerHTML = `
    <div class="sb-section">
      <div class="sb-title-row">
        <span class="sb-label">Ricerca rapida</span>
        <button type="button" class="tiny-btn mobile-only" id="sb-close-btn" aria-label="Chiudi filtri">Chiudi</button>
      </div>
      <div class="search-box">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input type="text" id="sb-search" class="search-input" placeholder="Cerca modello (es. Opus, Helium, Astra)…" value="${escapeHtml(state.searchQuery)}" />
      </div>
    </div>

    <div class="sb-section">
      <span class="sb-label">Aziende AI principali</span>
      <div class="provider-primary-grid">
        ${primaryProviders
          .map((p) => {
            const active = state.providers.includes(p.id);
            return `
              <button type="button" class="provider-chip ${active ? 'is-active' : ''}" data-provider="${p.id}" style="--prov-color:${p.accent}" aria-pressed="${active}">
                <span class="prov-dot"></span>
                <span>${escapeHtml(p.shortName)}</span>
              </button>`;
          })
          .join('')}
      </div>
      <span class="sb-hint" style="margin-top:2px;">Altri provider opzionali:</span>
      <div class="provider-secondary-grid">
        ${secondaryProviders
          .map((p) => {
            const active = state.providers.includes(p.id);
            return `
              <button type="button" class="provider-chip is-secondary ${active ? 'is-active' : ''}" data-provider="${p.id}" style="--prov-color:${p.accent}" aria-pressed="${active}">
                <span class="prov-dot"></span>
                <span>${escapeHtml(p.shortName)}</span>
              </button>`;
          })
          .join('')}
      </div>
    </div>

    <div class="sb-section">
      <div class="sb-title-row">
        <span class="sb-label">Livello di ragionamento</span>
      </div>
      <div class="segmented cols-5" role="group" aria-label="Livelli di ragionamento">
        ${REASONING_LEVELS.map((lvl) => `
          <button type="button" class="seg-btn ${state.reasoningLevel === lvl.id ? 'is-active' : ''}" data-level="${lvl.id}">
            ${escapeHtml(lvl.shortLabel)}
          </button>`).join('')}
        <button type="button" class="seg-btn ${state.reasoningLevel === 'all' ? 'is-active' : ''}" data-level="all">
          Tutti
        </button>
      </div>
      <div class="sb-hint">
        ${
          activeLevelMeta
            ? escapeHtml(activeLevelMeta.description)
            : 'Confronta insieme ogni combinazione Modello @ Livello (Low, Medium, High, xHigh).'
        }
      </div>
      ${
        state.reasoningLevel !== 'all'
          ? `
            <label class="checkbox-row" style="margin-top:2px;">
              <input type="checkbox" id="sb-fallback-toggle" ${state.includeFallbackLevel ? 'checked' : ''} />
              <span>Includi modelli senza ${escapeHtml(activeLevelMeta.shortLabel)} al livello max supportato</span>
            </label>`
          : ''
      }
    </div>

    <div class="sb-section">
      <span class="sb-label">Periodo di rilascio</span>
      <div class="segmented cols-4" role="group" aria-label="Finestra temporale">
        ${TIME_WINDOWS.map((tw) => `
          <button type="button" class="seg-btn ${state.timeWindow === tw.id ? 'is-active' : ''}" data-window="${tw.id}">
            ${escapeHtml(tw.label)}
          </button>`).join('')}
      </div>
      <label class="checkbox-row" style="margin-top:2px;">
        <input type="checkbox" id="sb-hide-superseded" ${state.hideSuperseded ? 'checked' : ''} />
        <span>Nascondi modelli superati (es. Hydrogen)</span>
      </label>
    </div>

    <hr class="divider" />

    <div class="sb-section">
      <span class="sb-label">Modalità parametri</span>
      <div class="mode-switch" role="tablist" aria-label="Modalità parametri">
        <button type="button" class="mode-btn ${state.paramMode === 'simple' ? 'is-active' : ''}" data-mode="simple" role="tab" aria-selected="${state.paramMode === 'simple'}">
          Parametri Semplici
        </button>
        <button type="button" class="mode-btn ${state.paramMode === 'complex' ? 'is-active' : ''}" data-mode="complex" role="tab" aria-selected="${state.paramMode === 'complex'}">
          Parametri Complessi
        </button>
      </div>
    </div>

    ${state.paramMode === 'simple' ? renderSimpleMode(state, activePreset, balanceVal, balanceText) : renderComplexMode(state, activeWeightSum, activeConstraintsCount)}
  `;

  bindSidebarEvents(container, state, { onToast, onCloseMobile });
}

function renderSimpleMode(state, activePreset, balanceVal, balanceText) {
  return `
    <div class="sb-section">
      <span class="sb-label">Sottocategoria d’uso</span>
      <div class="preset-list">
        ${SIMPLE_PRESETS.map((preset) => `
          <button type="button" class="preset-card ${state.simplePresetId === preset.id ? 'is-active' : ''}" data-preset="${preset.id}">
            <span class="preset-icon">${presetIconSvg(preset.icon)}</span>
            <span class="preset-body">
              <div class="preset-name">${escapeHtml(preset.name)}</div>
              <div class="preset-tag">${escapeHtml(preset.tagline)}</div>
            </span>
          </button>`).join('')}
      </div>
      <div class="panel-card" style="margin-top:4px;">
        <div class="slider-row">
          <div class="slider-head">
            <span class="slider-label">Bilanciamento</span>
            <span class="slider-val" id="sb-balance-val">${escapeHtml(balanceText)}</span>
          </div>
          <input type="range" id="sb-balance-slider" class="styled-range" min="-50" max="50" step="5" value="${balanceVal}" />
          <div class="balance-poles">
            <span>Più veloce / economico</span>
            <span>Più intelligente</span>
          </div>
        </div>
        <div class="field">
          <label>Budget massimo (Output / 1M token)</label>
          <div class="segmented cols-3">
            <button type="button" class="seg-btn ${state.simpleBudget === 'any' ? 'is-active' : ''}" data-budget="any">Qualsiasi</button>
            <button type="button" class="seg-btn ${state.simpleBudget === 'budget' ? 'is-active' : ''}" data-budget="budget">≤ $10/M</button>
            <button type="button" class="seg-btn ${state.simpleBudget === 'ultra_budget' ? 'is-active' : ''}" data-budget="ultra_budget">≤ $1.5/M</button>
          </div>
        </div>
      </div>
      <button type="button" class="text-link-btn" id="sb-refine-complex">
        Affina i pesi di “${escapeHtml(activePreset.shortName)}” nei parametri complessi →
      </button>
    </div>
  `;
}

function renderComplexMode(state, activeWeightSum, activeConstraintsCount) {
  return `
    <div class="sb-section">
      <div class="sb-title-row">
        <span class="sb-label">Pesi parametri (0–100)</span>
        <div style="display:flex;gap:5px;">
          <button type="button" class="tiny-btn" id="sb-reset-weights">Reset</button>
          <button type="button" class="tiny-btn is-primary" id="sb-save-preset">Salva preset</button>
        </div>
      </div>

      ${
        state.savedPresets.length > 0
          ? `
            <div class="saved-presets">
              ${state.savedPresets
                .map(
                  (p) => `
                  <span class="saved-chip">
                    <button type="button" data-apply-saved="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>
                    <button type="button" class="del-preset" data-del-saved="${escapeHtml(p.id)}" title="Elimina preset">×</button>
                  </span>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div class="panel-card">
        ${DIMENSIONS.map((dim) => {
          const val = Number(state.complexWeights[dim.id] ?? 0);
          const pct = Math.round((val / activeWeightSum) * 100);
          return `
            <div class="slider-row">
              <div class="slider-head">
                <span class="slider-label" title="${escapeHtml(dim.tooltip)}">
                  <span class="dim-dot" style="background:${dim.color}"></span>
                  ${escapeHtml(dim.label)}
                </span>
                <span class="slider-val" data-weight-readout="${dim.id}">${pct}%</span>
              </div>
              <input type="range" class="styled-range" data-weight-slider="${dim.id}" min="0" max="100" step="1" value="${val}" style="--range-color:${dim.color}" />
            </div>`;
        }).join('')}
      </div>
    </div>

    <div class="sb-section">
      <span class="sb-label">Simulatore costo reale / task</span>
      <div class="panel-card">
        <div class="slider-row">
          <div class="slider-head">
            <span class="slider-label">Token Input</span>
            <span class="slider-val" id="sim-in-val">${formatTokens(state.taskSim.inputTokens)}</span>
          </div>
          <input type="range" id="sim-in" class="styled-range" min="200" max="200000" step="200" value="${state.taskSim.inputTokens}" />
        </div>
        <div class="slider-row">
          <div class="slider-head">
            <span class="slider-label">Token Output visibili</span>
            <span class="slider-val" id="sim-out-val">${formatTokens(state.taskSim.outputTokens)}</span>
          </div>
          <input type="range" id="sim-out" class="styled-range" min="100" max="16000" step="100" value="${state.taskSim.outputTokens}" />
        </div>
        <div class="slider-row">
          <div class="slider-head">
            <span class="slider-label">Prompt Cache Hit</span>
            <span class="slider-val" id="sim-cache-val">${Math.round(state.taskSim.cacheHitRatio * 100)}%</span>
          </div>
          <input type="range" id="sim-cache" class="styled-range" min="0" max="90" step="5" value="${Math.round(state.taskSim.cacheHitRatio * 100)}" />
        </div>
        <span class="sb-hint">I thinking token interni del livello scelto vengono sommati automaticamente all’output fatturato.</span>
      </div>
    </div>

    <div class="sb-section">
      <div class="sb-title-row">
        <button type="button" class="text-link-btn" id="sb-toggle-constraints" style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;font-weight:700;color:var(--text-2);">
          ${state.constraintsOpen ? '▾' : '▸'} Vincoli rigidi ${activeConstraintsCount > 0 ? `(${activeConstraintsCount})` : ''}
        </button>
        ${activeConstraintsCount > 0 ? `<button type="button" class="tiny-btn" id="sb-reset-constraints">Pulisci</button>` : ''}
      </div>
      ${
        state.constraintsOpen
          ? `
            <div class="panel-card">
              <div class="constraints-grid">
                <div class="field">
                  <label>Max Input ($/1M)</label>
                  <input type="number" step="0.1" min="0" data-constraint="maxInputPrice" placeholder="Nessuno" value="${state.constraints.maxInputPrice ?? ''}" />
                </div>
                <div class="field">
                  <label>Max Output ($/1M)</label>
                  <input type="number" step="0.5" min="0" data-constraint="maxOutputPrice" placeholder="Nessuno" value="${state.constraints.maxOutputPrice ?? ''}" />
                </div>
                <div class="field">
                  <label>Max Latenza TTFT (s)</label>
                  <input type="number" step="0.5" min="0.1" data-constraint="maxTtft" placeholder="Nessuno" value="${state.constraints.maxTtft ?? ''}" />
                </div>
                <div class="field">
                  <label>Min Velocità (tok/s)</label>
                  <input type="number" step="10" min="0" data-constraint="minTps" placeholder="Nessuno" value="${state.constraints.minTps ?? ''}" />
                </div>
              </div>
              <div class="field">
                <label>Contesto minimo</label>
                <select data-constraint="minContext">
                  <option value="" ${!state.constraints.minContext ? 'selected' : ''}>Qualsiasi</option>
                  <option value="200000" ${Number(state.constraints.minContext) === 200000 ? 'selected' : ''}>Almeno 200K token</option>
                  <option value="500000" ${Number(state.constraints.minContext) === 500000 ? 'selected' : ''}>Almeno 500K token</option>
                  <option value="1000000" ${Number(state.constraints.minContext) === 1000000 ? 'selected' : ''}>Almeno 1M token</option>
                </select>
              </div>
              <label class="checkbox-row"><input type="checkbox" data-constraint-bool="requireVision" ${state.constraints.requireVision ? 'checked' : ''} /><span>Richiedi visione (immagini)</span></label>
              <label class="checkbox-row"><input type="checkbox" data-constraint-bool="requireAudioVideo" ${state.constraints.requireAudioVideo ? 'checked' : ''} /><span>Richiedi audio & video nativi</span></label>
              <label class="checkbox-row"><input type="checkbox" data-constraint-bool="requireCaching" ${state.constraints.requireCaching ? 'checked' : ''} /><span>Richiedi Prompt Caching</span></label>
              <label class="checkbox-row"><input type="checkbox" data-constraint-bool="requireOpenWeights" ${state.constraints.requireOpenWeights ? 'checked' : ''} /><span>Solo Open-Weight</span></label>
            </div>`
          : ''
      }
    </div>
  `;
}

function bindSidebarEvents(container, state, { onToast, onCloseMobile }) {
  container.querySelector('#sb-close-btn')?.addEventListener('click', () => onCloseMobile?.());

  const searchInput = container.querySelector('#sb-search');
  searchInput?.addEventListener('input', (e) => {
    patchState({ searchQuery: e.target.value }, { sidebar: false, main: true, header: false });
  });

  container.querySelectorAll('[data-provider]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ok = toggleProvider(btn.dataset.provider);
      if (!ok) onToast?.('Mantieni attiva almeno una azienda AI.', 'warn');
    });
  });

  container.querySelectorAll('[data-level]').forEach((btn) => {
    btn.addEventListener('click', () => {
      patchState({ reasoningLevel: btn.dataset.level }, { sidebar: true, main: true, header: false });
    });
  });

  container.querySelector('#sb-fallback-toggle')?.addEventListener('change', (e) => {
    patchState({ includeFallbackLevel: e.target.checked }, { sidebar: false, main: true, header: false });
  });

  container.querySelectorAll('[data-window]').forEach((btn) => {
    btn.addEventListener('click', () => {
      patchState({ timeWindow: btn.dataset.window }, { sidebar: true, main: true, header: false });
    });
  });

  container.querySelector('#sb-hide-superseded')?.addEventListener('change', (e) => {
    patchState({ hideSuperseded: e.target.checked }, { sidebar: false, main: true, header: false });
  });

  container.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => switchParamMode(btn.dataset.mode));
  });

  container.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => selectSimplePreset(btn.dataset.preset));
  });

  const balanceSlider = container.querySelector('#sb-balance-slider');
  const balanceReadout = container.querySelector('#sb-balance-val');
  balanceSlider?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (balanceReadout) {
      balanceReadout.textContent =
        val < -12
          ? `Priorità Velocità / Costo (${val})`
          : val > 12
            ? `Priorità Intelligenza (+${val})`
            : 'Bilanciato (0)';
    }
    const nextPatch = { speedVsIntelligence: val };
    if (state.matrixMetric !== 'totalScore') {
      nextPatch.matrixMetric = 'totalScore';
    }
    patchState(nextPatch, { sidebar: false, main: true, header: false });
  });

  container.querySelectorAll('[data-budget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      patchState({ simpleBudget: btn.dataset.budget }, { sidebar: true, main: true, header: false });
    });
  });

  container.querySelector('#sb-refine-complex')?.addEventListener('click', () => {
    switchParamMode('complex');
  });

  // Complex weight sliders (inline readout update, no sidebar re-render during drag)
  container.querySelectorAll('[data-weight-slider]').forEach((slider) => {
    slider.addEventListener('input', (e) => {
      const dimId = slider.dataset.weightSlider;
      setComplexWeight(dimId, e.target.value);
      const weights = state.complexWeights;
      const total = Object.values(weights).reduce((a, b) => a + Number(b || 0), 0) || 1;
      for (const d of DIMENSIONS) {
        const readout = container.querySelector(`[data-weight-readout="${d.id}"]`);
        if (readout) {
          readout.textContent = `${Math.round((Number(weights[d.id] ?? 0) / total) * 100)}%`;
        }
      }
    });
  });

  container.querySelector('#sb-reset-weights')?.addEventListener('click', () => {
    resetWeights();
    onToast?.('Pesi ripristinati ai valori bilanciati.', 'info');
  });

  container.querySelector('#sb-save-preset')?.addEventListener('click', () => {
    const name = window.prompt('Nome del preset personalizzato:');
    if (!name) return;
    const saved = saveCurrentPreset(name);
    if (saved) onToast?.(`Preset “${saved.name}” salvato.`, 'success');
  });

  container.querySelectorAll('[data-apply-saved]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applySavedPreset(btn.dataset.applySaved);
      onToast?.('Preset personalizzato applicato.', 'info');
    });
  });

  container.querySelectorAll('[data-del-saved]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteSavedPreset(btn.dataset.delSaved);
    });
  });

  // Simulator sliders
  const simIn = container.querySelector('#sim-in');
  const simOut = container.querySelector('#sim-out');
  const simCache = container.querySelector('#sim-cache');
  simIn?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    const el = container.querySelector('#sim-in-val');
    if (el) el.textContent = formatTokens(val);
    setTaskSimField('inputTokens', val);
  });
  simOut?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    const el = container.querySelector('#sim-out-val');
    if (el) el.textContent = formatTokens(val);
    setTaskSimField('outputTokens', val);
  });
  simCache?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    const el = container.querySelector('#sim-cache-val');
    if (el) el.textContent = `${val}%`;
    setTaskSimField('cacheHitRatio', val / 100);
  });

  // Constraints
  container.querySelector('#sb-toggle-constraints')?.addEventListener('click', () => {
    patchState({ constraintsOpen: !state.constraintsOpen }, { sidebar: true, main: false, header: false });
  });

  container.querySelector('#sb-reset-constraints')?.addEventListener('click', () => {
    resetConstraints();
    onToast?.('Vincoli rimossi.', 'info');
  });

  container.querySelectorAll('[data-constraint]').forEach((el) => {
    el.addEventListener('input', (e) => {
      const val = e.target.value === '' ? null : Number(e.target.value);
      setConstraint(el.dataset.constraint, val);
    });
    el.addEventListener('change', (e) => {
      const val = e.target.value === '' ? null : Number(e.target.value);
      setConstraint(el.dataset.constraint, val);
    });
  });

  container.querySelectorAll('[data-constraint-bool]').forEach((el) => {
    el.addEventListener('change', (e) => {
      setConstraint(el.dataset.constraintBool, e.target.checked);
    });
  });
}
