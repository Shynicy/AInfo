import { renderCompareView } from './components/compareView.js';
import { openDetailModal } from './components/detailModal.js';
import { renderMatrixView } from './components/matrixView.js';
import { renderRankingView } from './components/rankingView.js';
import { renderScatterView } from './components/scatterView.js';
import { openShareModal } from './components/shareModal.js';
import { renderSidebar } from './components/sidebar.js';
import { rankModels } from './engine/scoring.js';
import { syncFromOpenRouter } from './engine/sync.js';
import {
  getState,
  patchState,
  replaceAllModels,
  setSyncInfo,
  setTheme,
  subscribe,
} from './state/store.js';

const sidebarEl = document.getElementById('sidebar');
const mainEl = document.getElementById('main-content');
const detailRoot = document.getElementById('detail-modal-root');
const shareRoot = document.getElementById('share-modal-root');
const toastRoot = document.getElementById('toast-root');
const backdropEl = document.getElementById('sidebar-backdrop');
const toggleSidebarBtn = document.getElementById('btn-toggle-sidebar');
const shareBtn = document.getElementById('btn-share-app');
const syncBtn = document.getElementById('btn-sync-live');
const themeBtn = document.getElementById('btn-theme-toggle');
const compareBadge = document.getElementById('compare-count-badge');

let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
});

function showToast(message, type = 'info') {
  if (!toastRoot) return;
  const el = document.createElement('div');
  el.className = `toast is-${type}`;
  el.textContent = message;
  toastRoot.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    window.setTimeout(() => el.remove(), 260);
  }, 3200);
}

function setMobileSidebarOpen(open) {
  sidebarEl.classList.toggle('is-open', open);
  backdropEl.hidden = !open;
  toggleSidebarBtn?.setAttribute('aria-expanded', String(open));
}

function openDetail(key) {
  openDetailModal(detailRoot, key, getState(), {
    onToast: showToast,
  });
}

function renderHeader(state) {
  document.querySelectorAll('.view-tab').forEach((tab) => {
    const active = tab.dataset.view === state.activeView;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  if (compareBadge) {
    const count = state.compareIds.length;
    compareBadge.textContent = String(count);
    compareBadge.hidden = count === 0;
  }

  if (syncBtn) {
    syncBtn.classList.toggle('is-syncing', Boolean(state.isSyncing));
    syncBtn.disabled = Boolean(state.isSyncing);
  }
}

function renderMain(state) {
  const result = rankModels(state.models, state);
  switch (state.activeView) {
    case 'matrix':
      renderMatrixView(mainEl, state, result, { onOpenDetail: openDetail });
      break;
    case 'scatter':
      renderScatterView(mainEl, state, result, { onOpenDetail: openDetail });
      break;
    case 'compare':
      renderCompareView(mainEl, state, result, { onOpenDetail: openDetail, onToast: showToast });
      break;
    case 'ranking':
    default:
      renderRankingView(mainEl, state, result, { onOpenDetail: openDetail, onToast: showToast });
      break;
  }
}

function renderAll(state, meta = { sidebar: true, main: true, header: true }) {
  if (meta.header) renderHeader(state);
  if (meta.sidebar) {
    renderSidebar(sidebarEl, state, {
      onToast: showToast,
      onCloseMobile: () => setMobileSidebarOpen(false),
    });
  }
  if (meta.main) renderMain(state);
}

// Initial theme application
setTheme(getState().theme);

// Header navigation & actions
document.querySelectorAll('.view-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    patchState({ activeView: tab.dataset.view }, { sidebar: false, main: true, header: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
});

document.getElementById('brand-home')?.addEventListener('click', (e) => {
  e.preventDefault();
  patchState({ activeView: 'ranking' }, { sidebar: false, main: true, header: true });
});

toggleSidebarBtn?.addEventListener('click', () => {
  setMobileSidebarOpen(!sidebarEl.classList.contains('is-open'));
});

backdropEl?.addEventListener('click', () => setMobileSidebarOpen(false));

themeBtn?.addEventListener('click', () => {
  const next = getState().theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
  renderMain(getState()); // refresh heatmap colors for light/dark
});

shareBtn?.addEventListener('click', () => {
  openShareModal(shareRoot, {
    deferredInstallPrompt,
    onInstallConsumed: () => { deferredInstallPrompt = null; },
    onToast: showToast,
  });
});

syncBtn?.addEventListener('click', async () => {
  const st = getState();
  if (st.isSyncing) return;
  patchState({ isSyncing: true }, { sidebar: false, main: false, header: true });
  showToast('Sincronizzazione prezzi da OpenRouter in corso…', 'info');
  try {
    const report = await syncFromOpenRouter(st.models);
    replaceAllModels(report.updatedModels);
    setSyncInfo({ fetchedAt: report.fetchedAt, matchedCount: report.matchedCount, source: report.source }, report);
    showToast(`Sync riuscito: ${report.matchedCount} modelli verificati, ${report.changes.length} aggiornati.`, 'success');
  } catch (err) {
    setSyncInfo(st.lastSyncInfo, { error: err.message });
    showToast(`Sync non riuscito (${err.message}). Dati locali attivi.`, 'warn');
  } finally {
    patchState({ isSyncing: false }, { sidebar: false, main: false, header: true });
  }
});

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (shareRoot.innerHTML) {
      shareRoot.innerHTML = '';
      return;
    }
    if (detailRoot.innerHTML) {
      detailRoot.innerHTML = '';
      return;
    }
    setMobileSidebarOpen(false);
  }
  if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')) {
    e.preventDefault();
    const search = document.getElementById('sb-search');
    if (search) {
      if (window.innerWidth <= 1024) setMobileSidebarOpen(true);
      search.focus();
    }
  }
});

// Subscribe & initial render
subscribe(renderAll);
renderAll(getState(), { sidebar: true, main: true, header: true });

// Register PWA Service Worker
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
