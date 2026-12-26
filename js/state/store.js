import { CURATED_MODELS } from '../data/models.js';
import { DEFAULT_COMPLEX_WEIGHTS, DEFAULT_CONSTRAINTS, SIMPLE_PRESET_MAP } from '../data/presets.js';

const STORAGE_KEYS = {
  models: 'ainfo_v2_models',
  savedPresets: 'ainfo_v1_saved_presets',
  theme: 'ainfo_v1_theme',
  lastSync: 'ainfo_v1_last_sync',
};

function safeReadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeWriteJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function loadInitialModels() {
  const saved = safeReadJson(STORAGE_KEYS.models, null);
  if (Array.isArray(saved) && saved.length > 0) {
    return saved;
  }
  return structuredClone(CURATED_MODELS);
}

const initialPreset = SIMPLE_PRESET_MAP.daily;

const state = {
  models: loadInitialModels(),
  providers: ['anthropic', 'google', 'openai'],
  timeWindow: '12m',
  reasoningLevel: 'medium',
  includeFallbackLevel: false,
  hideSuperseded: false,
  searchQuery: '',

  paramMode: 'simple', // 'simple' | 'complex'
  simplePresetId: 'daily',
  speedVsIntelligence: 0, // -50 .. +50
  simpleBudget: 'any', // 'any' | 'budget' | 'ultra_budget'

  complexWeights: { ...DEFAULT_COMPLEX_WEIGHTS },
  taskSim: { ...initialPreset.taskProfile },
  constraints: { ...DEFAULT_CONSTRAINTS },
  constraintsOpen: false,

  savedPresets: safeReadJson(STORAGE_KEYS.savedPresets, []),
  activeView: 'ranking', // 'ranking' | 'matrix' | 'scatter' | 'compare'
  matrixMetric: 'totalScore', // 'totalScore' | 'reasoningDepth' | 'coding' | 'taskCost' | 'ttftSec' | 'thinkingTokens'
  scatterX: 'taskCost', // 'taskCost' | 'ttftSec' | 'tokensPerSec'
  scatterY: 'totalScore', // 'totalScore' | 'reasoningDepth' | 'coding' | 'generalQuality'
  compareIds: [],

  theme: localStorage.getItem(STORAGE_KEYS.theme) || 'dark',
  lastSyncInfo: safeReadJson(STORAGE_KEYS.lastSync, null),
  isSyncing: false,
  lastSyncReport: null,
};

const listeners = new Set();

export function getState() {
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(meta = { sidebar: true, main: true, header: true }) {
  for (const fn of listeners) {
    fn(state, meta);
  }
}

export function patchState(partial, meta = { sidebar: true, main: true, header: true }) {
  Object.assign(state, partial);
  emit(meta);
}

export function toggleProvider(providerId) {
  const exists = state.providers.includes(providerId);
  let next;
  if (exists) {
    if (state.providers.length === 1) return false; // keep at least one active
    next = state.providers.filter((id) => id !== providerId);
  } else {
    next = [...state.providers, providerId];
  }
  state.providers = next;
  emit({ sidebar: true, main: true, header: false });
  return true;
}

const STATIC_MATRIX_METRICS = new Set(['reasoningDepth', 'coding', 'ttftSec']);

export function selectSimplePreset(presetId) {
  const preset = SIMPLE_PRESET_MAP[presetId];
  if (!preset) return;
  state.simplePresetId = presetId;
  state.speedVsIntelligence = 0;
  state.taskSim = { ...preset.taskProfile };
  if (STATIC_MATRIX_METRICS.has(state.matrixMetric)) {
    state.matrixMetric = 'totalScore';
  }
  emit({ sidebar: true, main: true, header: false });
}

export function switchParamMode(mode) {
  if (mode === state.paramMode) return;
  if (mode === 'complex' && state.paramMode === 'simple') {
    const preset = SIMPLE_PRESET_MAP[state.simplePresetId] || SIMPLE_PRESET_MAP.daily;
    state.complexWeights = { ...preset.weights };
    state.taskSim = { ...preset.taskProfile };
  }
  state.paramMode = mode;
  emit({ sidebar: true, main: true, header: false });
}

export function setComplexWeight(dimId, value) {
  state.complexWeights = {
    ...state.complexWeights,
    [dimId]: Math.max(0, Math.min(100, Number(value))),
  };
  if (state.matrixMetric !== 'totalScore') {
    state.matrixMetric = 'totalScore';
  }
  // Do NOT re-render sidebar during drag so range slider stays silky smooth
  emit({ sidebar: false, main: true, header: false });
}

export function setTaskSimField(field, value) {
  state.taskSim = {
    ...state.taskSim,
    [field]: Number(value),
  };
  emit({ sidebar: false, main: true, header: false });
}

export function setConstraint(field, value) {
  state.constraints = {
    ...state.constraints,
    [field]: value,
  };
  emit({ sidebar: false, main: true, header: false });
}

export function resetConstraints() {
  state.constraints = { ...DEFAULT_CONSTRAINTS };
  state.simpleBudget = 'any';
  state.hideSuperseded = false;
  state.searchQuery = '';
  emit({ sidebar: true, main: true, header: false });
}

export function resetWeights() {
  state.complexWeights = { ...DEFAULT_COMPLEX_WEIGHTS };
  emit({ sidebar: true, main: true, header: false });
}

export function saveCurrentPreset(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const preset = {
    id: `custom_${Date.now()}`,
    name: clean,
    weights: { ...state.complexWeights },
    taskSim: { ...state.taskSim },
    constraints: { ...state.constraints },
    reasoningLevel: state.reasoningLevel,
  };
  state.savedPresets = [preset, ...state.savedPresets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
  safeWriteJson(STORAGE_KEYS.savedPresets, state.savedPresets);
  emit({ sidebar: true, main: false, header: false });
  return preset;
}

export function applySavedPreset(presetId) {
  const p = state.savedPresets.find((x) => x.id === presetId);
  if (!p) return;
  state.paramMode = 'complex';
  state.complexWeights = { ...p.weights };
  state.taskSim = { ...p.taskSim };
  state.constraints = { ...DEFAULT_CONSTRAINTS, ...(p.constraints || {}) };
  if (p.reasoningLevel) state.reasoningLevel = p.reasoningLevel;
  emit({ sidebar: true, main: true, header: false });
}

export function deleteSavedPreset(presetId) {
  state.savedPresets = state.savedPresets.filter((x) => x.id !== presetId);
  safeWriteJson(STORAGE_KEYS.savedPresets, state.savedPresets);
  emit({ sidebar: true, main: false, header: false });
}

export function toggleCompareId(key) {
  if (state.compareIds.includes(key)) {
    state.compareIds = state.compareIds.filter((k) => k !== key);
    emit({ sidebar: false, main: true, header: true });
    return { added: false, limitHit: false };
  }
  if (state.compareIds.length >= 4) {
    return { added: false, limitHit: true };
  }
  state.compareIds = [...state.compareIds, key];
  emit({ sidebar: false, main: true, header: true });
  return { added: true, limitHit: false };
}

export function setCompareIds(keys) {
  state.compareIds = Array.from(new Set(keys)).slice(0, 4);
  emit({ sidebar: false, main: true, header: true });
}

export function setTheme(theme) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  try {
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
  } catch {
    // ignore
  }
  document.documentElement.setAttribute('data-theme', state.theme);
  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', state.theme === 'light' ? '#EEEDE9' : '#09090B');
  emit({ sidebar: false, main: false, header: true });
}

export function upsertModel(modelObj) {
  const idx = state.models.findIndex((m) => m.id === modelObj.id);
  const next = [...state.models];
  if (idx >= 0) {
    next[idx] = structuredClone(modelObj);
  } else {
    next.unshift(structuredClone(modelObj));
  }
  state.models = next;
  safeWriteJson(STORAGE_KEYS.models, state.models);
  emit({ sidebar: true, main: true, header: false });
}

export function replaceAllModels(modelsList) {
  state.models = structuredClone(modelsList);
  safeWriteJson(STORAGE_KEYS.models, state.models);
  emit({ sidebar: true, main: true, header: true });
}

export function deleteModel(modelId) {
  state.models = state.models.filter((m) => m.id !== modelId);
  state.compareIds = state.compareIds.filter((k) => !k.startsWith(`${modelId}@`));
  safeWriteJson(STORAGE_KEYS.models, state.models);
  emit({ sidebar: true, main: true, header: true });
}

export function resetModelToCurated(modelId) {
  const orig = CURATED_MODELS.find((m) => m.id === modelId);
  if (!orig) return false;
  upsertModel(orig);
  return true;
}

export function resetAllModelsToCurated() {
  state.models = structuredClone(CURATED_MODELS);
  try {
    localStorage.removeItem(STORAGE_KEYS.models);
  } catch {
    // ignore
  }
  emit({ sidebar: true, main: true, header: true });
}

export function setSyncInfo(info, report = null) {
  state.lastSyncInfo = info;
  state.lastSyncReport = report;
  safeWriteJson(STORAGE_KEYS.lastSync, info);
  emit({ sidebar: false, main: false, header: true });
}
