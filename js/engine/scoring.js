import {
  DIMENSIONS,
  DIMENSION_MAP,
  LEVEL_ORDER,
  REASONING_LEVEL_MAP,
  REFERENCE_DATE,
  SIMPLE_PRESET_MAP,
  TIME_WINDOWS,
} from '../data/presets.js';
import { compareEntryKey, formatLatency, formatUsd, monthsSince } from '../utils/format.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function getEffectiveReferenceDate() {
  const nowIso = new Date().toISOString().slice(0, 10);
  return nowIso > REFERENCE_DATE ? nowIso : REFERENCE_DATE;
}

export function normalizeWeights(rawWeights) {
  const cleaned = {};
  let sum = 0;
  for (const dim of DIMENSIONS) {
    const val = Math.max(0, Number(rawWeights?.[dim.id] ?? 0));
    cleaned[dim.id] = val;
    sum += val;
  }
  if (sum <= 0) {
    const equal = 1 / DIMENSIONS.length;
    for (const dim of DIMENSIONS) cleaned[dim.id] = equal;
    return cleaned;
  }
  const normalized = {};
  for (const dim of DIMENSIONS) {
    normalized[dim.id] = cleaned[dim.id] / sum;
  }
  return normalized;
}

export function computeEffectiveWeights(state) {
  if (state.paramMode === 'complex') {
    return normalizeWeights(state.complexWeights);
  }
  const preset = SIMPLE_PRESET_MAP[state.simplePresetId] || SIMPLE_PRESET_MAP.daily;
  const base = preset.weights;
  const shift = clamp(Number(state.speedVsIntelligence ?? 0), -50, 50) / 50; // -1 (speed/cost) .. +1 (intelligence)
  const adjusted = {};

  for (const dim of DIMENSIONS) {
    let factor = 1;
    if (dim.group === 'intelligence') {
      factor = shift >= 0 ? 1 + shift * 1.15 : Math.max(0.25, 1 + shift * 0.65);
    } else if (dim.group === 'efficiency') {
      factor = shift <= 0 ? 1 + Math.abs(shift) * 1.15 : Math.max(0.18, 1 - shift * 0.78);
    } else {
      factor = 1 + shift * 0.1;
    }
    adjusted[dim.id] = Math.max(0, (base[dim.id] ?? 0) * factor);
  }
  return normalizeWeights(adjusted);
}

export function getActiveTaskProfile(state) {
  if (state.paramMode === 'complex') {
    return {
      inputTokens: Math.max(100, Number(state.taskSim?.inputTokens ?? 2000)),
      outputTokens: Math.max(50, Number(state.taskSim?.outputTokens ?? 600)),
      cacheHitRatio: clamp(Number(state.taskSim?.cacheHitRatio ?? 0.25), 0, 0.95),
    };
  }
  const preset = SIMPLE_PRESET_MAP[state.simplePresetId] || SIMPLE_PRESET_MAP.daily;
  return { ...preset.taskProfile };
}

export function getHighestSupportedLevelAtOrBelow(model, targetLevelId) {
  const targetIdx = LEVEL_ORDER.indexOf(targetLevelId);
  const supported = LEVEL_ORDER.filter((lvl) => model.supportedLevels.includes(lvl) && model.levels?.[lvl]);
  if (supported.length === 0) return null;
  if (targetIdx === -1) return supported[supported.length - 1];

  const candidates = supported.filter((lvl) => LEVEL_ORDER.indexOf(lvl) <= targetIdx);
  if (candidates.length > 0) return candidates[candidates.length - 1];
  return supported[0];
}

export function computeTaskMetrics(model, levelId, taskSim) {
  const levelData = model.levels?.[levelId];
  if (!levelData) return null;

  const inputTokens = Math.max(100, Number(taskSim.inputTokens ?? 1200));
  const outputTokens = Math.max(50, Number(taskSim.outputTokens ?? 450));
  const rawCache = clamp(Number(taskSim.cacheHitRatio ?? 0), 0, 0.95);
  const effectiveCacheRatio = model.promptCaching ? rawCache : 0;

  const cachedInputTokens = Math.round(inputTokens * effectiveCacheRatio);
  const billableInputTokens = Math.max(0, inputTokens - cachedInputTokens);
  const thinkingTokens = Math.round(outputTokens * Math.max(0, Number(levelData.thinkingMultiplier ?? 0)));
  const totalOutputBilledTokens = outputTokens + thinkingTokens;

  const inPrice = Math.max(0, Number(model.pricing?.inputPer1M ?? 0));
  const outPrice = Math.max(0, Number(model.pricing?.outputPer1M ?? 0));
  const cachedPrice = model.promptCaching
    ? Math.max(0, Number(model.pricing?.cachedInputPer1M ?? inPrice))
    : inPrice;

  const inputCostUsd = (billableInputTokens * inPrice + cachedInputTokens * cachedPrice) / 1_000_000;
  const outputCostUsd = (totalOutputBilledTokens * outPrice) / 1_000_000;
  const taskCostUsd = inputCostUsd + outputCostUsd;

  const visibleTokens = Math.max(1, inputTokens + outputTokens);
  const blendedPricePer1M = (taskCostUsd / visibleTokens) * 1_000_000;
  const ttftSec = Math.max(0.05, Number(levelData.ttftSec ?? 1));
  const tokensPerSec = Math.max(5, Number(levelData.tokensPerSec ?? 60));
  const totalResponseSec = ttftSec + outputTokens / tokensPerSec;

  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    billableInputTokens,
    thinkingTokens,
    totalOutputBilledTokens,
    inputCostUsd,
    outputCostUsd,
    taskCostUsd,
    costPer1kTasksUsd: taskCostUsd * 1000,
    blendedPricePer1M,
    ttftSec,
    tokensPerSec,
    totalResponseSec,
  };
}

export function scoreEntry(model, levelId, weights, taskSim, options = {}) {
  const levelData = model.levels?.[levelId];
  if (!levelData) return null;

  const metrics = computeTaskMetrics(model, levelId, taskSim);
  const normCostPer10K = metrics.taskCostUsd / Math.max((metrics.inputTokens + metrics.outputTokens) / 10000, 0.1);

  const dimensionScores = {
    reasoningDepth: clamp(Number(levelData.reasoningDepth ?? 50), 0, 100),
    coding: clamp(Number(levelData.coding ?? 50), 0, 100),
    generalQuality: clamp(Number(levelData.generalQuality ?? 50), 0, 100),
    costEfficiency: clamp(100 - 27 * Math.log10(Math.max(normCostPer10K, 0.0012) / 0.0012), 0, 100),
    latency: clamp(100 - 40 * Math.log10(Math.max(metrics.ttftSec, 0.25) / 0.25), 0, 100),
    throughput: clamp(10 + 90 * (Math.log10(Math.max(metrics.tokensPerSec, 20) / 20) / Math.log10(260 / 20)), 0, 100),
    contextWindow: clamp(35 + 65 * (Math.log10(Math.max(model.contextWindow || 64000, 64000) / 64000) / Math.log10(10000000 / 64000)), 0, 100),
  };

  let weightedSum = 0;
  const contributions = {};
  for (const dim of DIMENSIONS) {
    const c = dimensionScores[dim.id] * (weights[dim.id] ?? 0);
    contributions[dim.id] = c;
    weightedSum += c;
  }

  // Soft multimodal bonus when the user chooses the Multimodal preset
  const presetRequiredMods = options.softRequiredModalities || [];
  let modalityMatch = true;
  if (presetRequiredMods.length > 0) {
    const missing = presetRequiredMods.filter((m) => !model.modalities.includes(m));
    modalityMatch = missing.length === 0;
    if (!modalityMatch) {
      weightedSum = Math.max(0, weightedSum - missing.length * 9);
    }
  }

  const totalScore = Math.round(clamp(weightedSum, 0, 100) * 10) / 10;

  // Identify top weighted drivers and weakest high-weight dimension for human explanation
  const weightedDims = DIMENSIONS
    .filter((d) => (weights[d.id] ?? 0) >= 0.05)
    .sort((a, b) => contributions[b.id] - contributions[a.id]);

  const topTwo = weightedDims.slice(0, 2);
  const weakest = [...weightedDims].sort((a, b) => dimensionScores[a.id] - dimensionScores[b.id])[0];

  const levelMeta = REASONING_LEVEL_MAP[levelId];
  const reasonParts = [];
  if (topTwo.length === 2) {
    reasonParts.push(`Eccelle in ${topTwo[0].shortLabel.toLowerCase()} (${Math.round(dimensionScores[topTwo[0].id])}) e ${topTwo[1].shortLabel.toLowerCase()} (${Math.round(dimensionScores[topTwo[1].id])})`);
  } else if (topTwo.length === 1) {
    reasonParts.push(`Punto forte: ${topTwo[0].shortLabel.toLowerCase()} (${Math.round(dimensionScores[topTwo[0].id])})`);
  }
  reasonParts.push(`${formatUsd(metrics.taskCostUsd)}/task, TTFT ${formatLatency(metrics.ttftSec)}`);
  if (weakest && dimensionScores[weakest.id] < 65) {
    reasonParts.push(`limite in ${weakest.shortLabel.toLowerCase()}`);
  }
  if (!modalityMatch) {
    reasonParts.push('senza audio/video nativi');
  }

  return {
    key: compareEntryKey(model.id, levelId),
    model,
    levelId,
    levelLabel: levelMeta?.label || levelId,
    requestedLevel: options.requestedLevel || levelId,
    isFallbackLevel: Boolean(options.isFallbackLevel),
    modalityMatch,
    totalScore,
    dimensionScores,
    contributions,
    metrics,
    reasonSummary: reasonParts.join(' · '),
    topDimension: topTwo[0]?.id || 'reasoningDepth',
    weakestDimension: weakest?.id || null,
  };
}

export function passesBaseFilters(model, state, refDate) {
  // Provider toggle
  if (!state.providers.includes(model.provider)) return { ok: false, reason: 'provider' };

  // Superseded filter
  if (state.hideSuperseded && model.status === 'superseded') return { ok: false, reason: 'superseded' };

  // Search query
  const q = (state.searchQuery || '').trim().toLowerCase();
  if (q) {
    const hay = `${model.name} ${model.family || ''} ${model.provider} ${model.id} ${model.summary || ''}`.toLowerCase();
    if (!hay.includes(q)) return { ok: false, reason: 'search' };
  }

  // Time window
  const tw = TIME_WINDOWS.find((t) => t.id === state.timeWindow);
  if (tw && tw.months !== null) {
    const ageMonths = monthsSince(model.releaseDate, refDate);
    if (ageMonths > tw.months) return { ok: false, reason: 'time' };
  }

  // Simple mode quick budget
  if (state.paramMode === 'simple') {
    const maxOut = Number(model.pricing?.outputPer1M ?? 0);
    if (state.simpleBudget === 'ultra_budget' && maxOut > 1.5) return { ok: false, reason: 'constraint' };
    if (state.simpleBudget === 'budget' && maxOut > 10.0) return { ok: false, reason: 'constraint' };
  }

  // Complex hard constraints (model-level)
  if (state.paramMode === 'complex') {
    const c = state.constraints || {};
    if (c.maxInputPrice !== null && c.maxInputPrice !== '' && model.pricing.inputPer1M > Number(c.maxInputPrice)) {
      return { ok: false, reason: 'constraint' };
    }
    if (c.maxOutputPrice !== null && c.maxOutputPrice !== '' && model.pricing.outputPer1M > Number(c.maxOutputPrice)) {
      return { ok: false, reason: 'constraint' };
    }
    if (c.minContext !== null && c.minContext !== '' && model.contextWindow < Number(c.minContext)) {
      return { ok: false, reason: 'constraint' };
    }
    if (c.requireVision && !model.modalities.includes('image')) return { ok: false, reason: 'constraint' };
    if (c.requireAudioVideo && !(model.modalities.includes('audio') && model.modalities.includes('video'))) {
      return { ok: false, reason: 'constraint' };
    }
    if (c.requireCaching && !model.promptCaching) return { ok: false, reason: 'constraint' };
    if (c.requireOpenWeights && !model.openWeights) return { ok: false, reason: 'constraint' };
  }

  return { ok: true };
}

export function rankModels(models, state) {
  const refDate = getEffectiveReferenceDate();
  const effectiveWeights = computeEffectiveWeights(state);
  const taskSim = getActiveTaskProfile(state);
  const softRequiredModalities = state.paramMode === 'simple'
    ? (SIMPLE_PRESET_MAP[state.simplePresetId]?.requiredModalities || [])
    : [];

  const entries = [];
  const excludedForLevel = [];
  let excludedByConstraints = 0;
  const filteredModels = [];

  for (const model of models) {
    const baseCheck = passesBaseFilters(model, state, refDate);
    if (!baseCheck.ok) {
      if (baseCheck.reason === 'constraint') excludedByConstraints += 1;
      continue;
    }
    filteredModels.push(model);

    if (state.reasoningLevel === 'all') {
      for (const lvl of LEVEL_ORDER) {
        if (!model.supportedLevels.includes(lvl) || !model.levels?.[lvl]) continue;
        const e = scoreEntry(model, lvl, effectiveWeights, taskSim, {
          requestedLevel: 'all',
          softRequiredModalities,
        });
        if (!e) continue;
        if (passesLevelConstraints(e, state)) {
          entries.push(e);
        } else {
          excludedByConstraints += 1;
        }
      }
    } else {
      const target = state.reasoningLevel;
      const supportsTarget = model.supportedLevels.includes(target) && Boolean(model.levels?.[target]);
      let chosenLevel = target;
      let isFallback = false;

      if (!supportsTarget) {
        if (!state.includeFallbackLevel) {
          excludedForLevel.push(model);
          continue;
        }
        chosenLevel = getHighestSupportedLevelAtOrBelow(model, target);
        if (!chosenLevel) {
          excludedForLevel.push(model);
          continue;
        }
        isFallback = true;
      }

      const e = scoreEntry(model, chosenLevel, effectiveWeights, taskSim, {
        requestedLevel: target,
        isFallbackLevel: isFallback,
        softRequiredModalities,
      });
      if (!e) continue;
      if (passesLevelConstraints(e, state)) {
        entries.push(e);
      } else {
        excludedByConstraints += 1;
      }
    }
  }

  entries.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (a.metrics.taskCostUsd !== b.metrics.taskCostUsd) return a.metrics.taskCostUsd - b.metrics.taskCostUsd;
    return a.metrics.ttftSec - b.metrics.ttftSec;
  });

  const bestScore = entries.length > 0 ? entries[0].totalScore : 0;
  entries.forEach((entry, idx) => {
    entry.rank = idx + 1;
    entry.deltaFromBest = Math.round((entry.totalScore - bestScore) * 10) / 10;
  });

  return {
    entries,
    filteredModels,
    excludedForLevel,
    excludedByConstraints,
    effectiveWeights,
    taskSim,
    refDate,
  };
}

function passesLevelConstraints(entry, state) {
  if (state.paramMode !== 'complex') return true;
  const c = state.constraints || {};
  if (c.maxTtft !== null && c.maxTtft !== '' && entry.metrics.ttftSec > Number(c.maxTtft)) return false;
  if (c.minTps !== null && c.minTps !== '' && entry.metrics.tokensPerSec < Number(c.minTps)) return false;
  return true;
}

export function buildMatrixData(filteredModels, effectiveWeights, taskSim, softRequiredModalities = []) {
  return filteredModels.map((model) => {
    const cells = {};
    for (const lvl of LEVEL_ORDER) {
      if (model.supportedLevels.includes(lvl) && model.levels?.[lvl]) {
        cells[lvl] = scoreEntry(model, lvl, effectiveWeights, taskSim, {
          requestedLevel: lvl,
          softRequiredModalities,
        });
      } else {
        cells[lvl] = null;
      }
    }
    return { model, cells };
  });
}

export function computeParetoFrontier(points, xLowerIsBetter = true, yHigherIsBetter = true) {
  if (points.length === 0) return [];
  const frontier = [];

  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    let dominated = false;
    for (let j = 0; j < points.length; j += 1) {
      if (i === j) continue;
      const b = points[j];
      const bBetterOrEqX = xLowerIsBetter ? b.x <= a.x : b.x >= a.x;
      const bBetterOrEqY = yHigherIsBetter ? b.y >= a.y : b.y <= a.y;
      const bStrictlyBetter = (xLowerIsBetter ? b.x < a.x : b.x > a.x) || (yHigherIsBetter ? b.y > a.y : b.y < a.y);
      if (bBetterOrEqX && bBetterOrEqY && bStrictlyBetter) {
        dominated = true;
        break;
      }
    }
    if (!dominated) frontier.push(a);
  }

  return frontier.sort((a, b) => a.x - b.x);
}
