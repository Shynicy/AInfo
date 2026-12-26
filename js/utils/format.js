const IT_MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatUsd(value) {
  if (!Number.isFinite(value) || value < 0) return '$—';
  if (value === 0) return '$0.00';
  if (value < 0.001) return `$${value.toFixed(5)}`;
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  if (value < 100) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(0)}`;
}

export function formatPricePer1M(value) {
  if (!Number.isFinite(value) || value < 0) return '$—';
  if (value < 0.1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

export function formatTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1000000) {
    const m = n / 1000000;
    return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(2).replace(/0$/, '')}M`;
  }
  if (n >= 1000) {
    const k = n / 1000;
    return `${k >= 100 || k % 1 === 0 ? Math.round(k) : k.toFixed(1)}K`;
  }
  return String(Math.round(n));
}

export function formatLatency(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  if (sec < 1) return `${sec.toFixed(2)}s`;
  if (sec < 10) return `${sec.toFixed(1)}s`;
  return `${Math.round(sec)}s`;
}

export function formatScore(value) {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(1);
}

export function formatDateIt(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return 'N/D';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const [, year, monthStr, dayStr] = match;
  const monthIdx = Math.max(0, Math.min(11, parseInt(monthStr, 10) - 1));
  return `${parseInt(dayStr, 10)} ${IT_MONTHS[monthIdx]} ${year}`;
}

export function monthsSince(isoDate, refIso) {
  if (!isoDate) return Infinity;
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const ref = new Date(`${refIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || Number.isNaN(ref.getTime())) return Infinity;
  const diffDays = (ref.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays / 30.4375;
}

export function compareEntryKey(modelId, levelId) {
  return `${modelId}@${levelId}`;
}

export function parseCompareKey(key) {
  const idx = key.lastIndexOf('@');
  if (idx === -1) return { modelId: key, levelId: 'medium' };
  return { modelId: key.slice(0, idx), levelId: key.slice(idx + 1) };
}

export function modalityLabel(mod) {
  switch (mod) {
    case 'text': return 'Testo';
    case 'image': return 'Immagini';
    case 'audio': return 'Audio';
    case 'video': return 'Video';
    default: return mod;
  }
}

export function formatRelativeTime(isoTimestamp) {
  if (!isoTimestamp) return 'Mai';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return 'Sconosciuto';
  return dt.toLocaleString('it-IT', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
