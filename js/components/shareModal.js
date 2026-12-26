import { escapeHtml } from '../utils/format.js';
import { renderQrSvg } from '../utils/qrcode.js';

export const PUBLIC_APP_URL = 'https://shynicy.github.io/AInfo/';

export function getShareAppUrl() {
  if (typeof location === 'undefined') return PUBLIC_APP_URL;
  const host = location.hostname;
  if (!host || host === 'localhost' || host === '127.0.0.1' || location.protocol === 'file:') {
    return PUBLIC_APP_URL;
  }
  const cleanPath = location.pathname.endsWith('/index.html')
    ? location.pathname.slice(0, -'index.html'.length)
    : location.pathname;
  return `${location.origin}${cleanPath}`;
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('Copia non riuscita');
}

export function openShareModal(root, { deferredInstallPrompt, onInstallConsumed, onToast }) {
  const shareUrl = getShareAppUrl();
  const isLocal = typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  const qrSvg = renderQrSvg(shareUrl, { margin: 4, darkColor: '#0B0F17', lightColor: '#FFFFFF' });
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  root.innerHTML = `
    <div class="modal-overlay" id="sm-overlay" role="dialog" aria-modal="true" aria-label="Apri e installa AInfo su altri dispositivi">
      <div class="modal-panel share-modal-panel">
        <div class="modal-header">
          <div>
            <h2 style="margin:0;font-size:20px;font-weight:800;letter-spacing:-0.02em;">Apri su telefono & Installa App</h2>
            <p style="margin:4px 0 0;font-size:12.5px;color:var(--text-2);">Inquadra il QR code oppure copia il link per aprire e installare AInfo in 2 secondi da qualsiasi dispositivo.</p>
          </div>
          <button type="button" class="icon-btn" id="sm-close" aria-label="Chiudi">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>

        <div class="modal-body" style="gap:16px;">
          <div class="share-qr-wrap">
            <div class="share-qr-box">
              ${qrSvg}
            </div>
            <div class="share-qr-caption">
              Inquadra con la fotocamera del telefono (Android o iPhone)
            </div>
          </div>

          <div class="share-link-section">
            <label for="sm-url-input" class="sb-label">Link diretto (Chrome / Safari)</label>
            <div class="share-link-row">
              <input type="text" id="sm-url-input" class="share-url-input" value="${escapeHtml(shareUrl)}" readonly />
              <button type="button" class="action-btn is-primary" id="sm-copy-btn">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
                <span id="sm-copy-label">Copia link</span>
              </button>
            </div>
            ${
              isLocal
                ? '<div class="sb-hint">Stai usando la versione locale: il QR e il link puntano automaticamente al sito pubblico HTTPS su GitHub Pages, raggiungibile da qualsiasi telefono.</div>'
                : ''
            }
          </div>

          <div class="share-quick-actions">
            ${
              deferredInstallPrompt
                ? `
                  <button type="button" class="action-btn is-primary" id="sm-install-pwa" style="flex:1;">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="7 10 12 15 17 10"></polyline>
                      <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                    Installa app su questo dispositivo
                  </button>`
                : ''
            }
            <a href="${escapeHtml(shareUrl)}" target="_blank" rel="noopener noreferrer" class="action-btn" style="text-decoration:none;">
              Apri link
            </a>
            ${
              canNativeShare
                ? '<button type="button" class="action-btn" id="sm-native-share">Condividi…</button>'
                : ''
            }
          </div>

          <div class="share-steps-grid">
            <div class="share-step-card">
              <h4>Android (Chrome)</h4>
              <p>Apri il link → tocca <strong>⋮</strong> in alto a destra → <strong>Installa app</strong> (o <em>Aggiungi a schermata Home</em>).</p>
            </div>
            <div class="share-step-card">
              <h4>iPhone / iPad (Safari)</h4>
              <p>Apri il link → tocca <strong>Condividi</strong> in basso → <strong>Aggiungi alla schermata Home</strong>.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = '';
  };

  root.querySelector('#sm-close')?.addEventListener('click', close);
  root.querySelector('#sm-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'sm-overlay') close();
  });

  const urlInput = root.querySelector('#sm-url-input');
  urlInput?.addEventListener('click', () => urlInput.select());

  const copyBtn = root.querySelector('#sm-copy-btn');
  const copyLabel = root.querySelector('#sm-copy-label');
  copyBtn?.addEventListener('click', async () => {
    try {
      await copyText(shareUrl);
      if (copyLabel) copyLabel.textContent = '✓ Copiato!';
      onToast?.('Link copiato negli appunti!', 'success');
      window.setTimeout(() => {
        if (copyLabel) copyLabel.textContent = 'Copia link';
      }, 2200);
    } catch {
      urlInput?.select();
      onToast?.('Seleziona il link e premi Ctrl+C per copiarlo.', 'warn');
    }
  });

  root.querySelector('#sm-native-share')?.addEventListener('click', async () => {
    try {
      await navigator.share({
        title: 'AInfo — Confronto Modelli AI',
        text: 'Confronta Claude, Gemini, GPT e altri modelli AI con livelli di ragionamento e costi reali.',
        url: shareUrl,
      });
    } catch {
      // User canceled share dialog
    }
  });

  root.querySelector('#sm-install-pwa')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    try {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      onInstallConsumed?.();
      if (choice?.outcome === 'accepted') {
        onToast?.('Installazione di AInfo avviata!', 'success');
        close();
      }
    } catch {
      onToast?.('Usa il menu del browser per installare AInfo.', 'info');
    }
  });
}
