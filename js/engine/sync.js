const RELEVANT_PREFIXES = [
  'anthropic/',
  'google/',
  'openai/',
  'deepseek/',
  'x-ai/',
  'meta-llama/',
  'meta/',
];

function inferProvider(orId) {
  if (orId.startsWith('anthropic/')) return 'anthropic';
  if (orId.startsWith('google/')) return 'google';
  if (orId.startsWith('openai/')) return 'openai';
  if (orId.startsWith('deepseek/')) return 'deepseek';
  if (orId.startsWith('x-ai/')) return 'xai';
  if (orId.startsWith('meta-llama/') || orId.startsWith('meta/')) return 'meta';
  return null;
}

function normalizeId(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function parsePerMillion(rawPrice) {
  const num = Number(rawPrice);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 1_000_000 * 1000) / 1000;
}

async function fetchOpenRouterCatalog() {
  // Try local Python CORS-safe proxy first (when served by server.py on localhost)
  const isLocalHost =
    typeof location !== 'undefined' &&
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

  let proxyErr = null;
  if (isLocalHost) {
    try {
      const res = await fetch('/api/sync/openrouter', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const payload = await res.json();
        if (payload?.ok && Array.isArray(payload.models)) {
          return { source: 'proxy', fetchedAt: payload.fetchedAt, models: payload.models };
        }
        throw new Error(payload?.error || 'Risposta proxy non valida');
      }
      if (!res.ok && contentType.includes('application/json')) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || `Errore server sync (HTTP ${res.status})`);
      }
    } catch (err) {
      proxyErr = err;
    }
  }

  // Direct browser call (standard path on GitHub Pages / static hosting, or fallback if proxy is unavailable)
  try {
    const directRes = await fetch('https://openrouter.ai/api/v1/models', { cache: 'no-store' });
    if (!directRes.ok) {
      throw new Error(`OpenRouter HTTP ${directRes.status}`);
    }
    const data = await directRes.json();
    const raw = Array.isArray(data?.data) ? data.data : [];
    const models = raw.filter((m) => RELEVANT_PREFIXES.some((p) => String(m?.id || '').startsWith(p)));
    return { source: 'direct', fetchedAt: new Date().toISOString(), models };
  } catch (directErr) {
    throw new Error(directErr?.message || proxyErr?.message || 'Rete non disponibile');
  }
}

export async function syncFromOpenRouter(currentModels) {
  const catalog = await fetchOpenRouterCatalog();
  const remoteByNormId = new Map();
  for (const rm of catalog.models) {
    remoteByNormId.set(normalizeId(rm.id), rm);
    remoteByNormId.set(normalizeId(String(rm.id).split('/').pop()), rm);
  }

  const matchedIds = new Set();
  const changes = [];
  const updatedModels = currentModels.map((model) => {
    let remote = null;
    const candidates = [model.id, ...(model.openRouterIds || [])];
    for (const c of candidates) {
      const hit = remoteByNormId.get(normalizeId(c));
      if (hit) {
        remote = hit;
        break;
      }
    }
    if (!remote) return model;

    matchedIds.add(remote.id);
    const nextIn = parsePerMillion(remote.pricing?.prompt);
    const nextOut = parsePerMillion(remote.pricing?.completion);
    const nextCtx = Number(remote.context_length || remote.top_provider?.context_length || 0);
    const nextMaxOut = Number(remote.top_provider?.max_completion_tokens || 0);

    const cloned = structuredClone(model);
    const diffFields = [];

    if (nextIn !== null && Math.abs(nextIn - cloned.pricing.inputPer1M) > 0.001) {
      diffFields.push(`Input $${cloned.pricing.inputPer1M} → $${nextIn}`);
      cloned.pricing.inputPer1M = nextIn;
    }
    if (nextOut !== null && Math.abs(nextOut - cloned.pricing.outputPer1M) > 0.001) {
      diffFields.push(`Output $${cloned.pricing.outputPer1M} → $${nextOut}`);
      cloned.pricing.outputPer1M = nextOut;
    }
    if (nextCtx >= 4096 && nextCtx !== cloned.contextWindow) {
      diffFields.push(`Contesto ${cloned.contextWindow.toLocaleString('it-IT')} → ${nextCtx.toLocaleString('it-IT')}`);
      cloned.contextWindow = nextCtx;
    }
    if (nextMaxOut >= 1024 && nextMaxOut !== cloned.maxOutput) {
      diffFields.push(`Max out ${cloned.maxOutput.toLocaleString('it-IT')} → ${nextMaxOut.toLocaleString('it-IT')}`);
      cloned.maxOutput = nextMaxOut;
    }

    cloned.lastSyncedAt = catalog.fetchedAt;
    if (diffFields.length > 0) {
      changes.push({ modelName: cloned.name, remoteId: remote.id, diffs: diffFields });
    }
    return cloned;
  });

  // Discover recent primary-provider text-output models not yet present locally
  const excludedSuffixes = [':free', ':batch', ':tee', ':nitro', ':extended'];
  const cutoffTs = Math.floor(Date.now() / 1000) - 365 * 24 * 3600;
  const discovered = catalog.models
    .filter((rm) => {
      if (matchedIds.has(rm.id)) return false;
      const prov = inferProvider(rm.id);
      if (!prov || !['anthropic', 'google', 'openai'].includes(prov)) return false;
      if (excludedSuffixes.some((suffix) => rm.id.includes(suffix))) return false;
      const modality = String(rm.architecture?.modality || '').toLowerCase();
      if (modality && !modality.includes('->text')) return false;
      return !rm.created || Number(rm.created) >= cutoffTs;
    })
    .slice(0, 12)
    .map((rm) => ({
      id: rm.id.split('/').pop().replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase(),
      openRouterId: rm.id,
      name: String(rm.name || rm.id).replace(/^(Anthropic|Google|OpenAI):\s*/i, ''),
      provider: inferProvider(rm.id),
      releaseDate: rm.created
        ? new Date(Number(rm.created) * 1000).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      contextWindow: Number(rm.context_length || 200000),
      maxOutput: Number(rm.top_provider?.max_completion_tokens || 65536),
      inputPer1M: parsePerMillion(rm.pricing?.prompt) ?? 2.0,
      outputPer1M: parsePerMillion(rm.pricing?.completion) ?? 10.0,
    }));

  return {
    source: catalog.source,
    fetchedAt: catalog.fetchedAt,
    remoteCount: catalog.models.length,
    matchedCount: matchedIds.size,
    changes,
    discovered,
    updatedModels,
  };
}
