# AInfo — Confronto Modelli AI

**AInfo** è una Web App moderna, responsive e installabile come **PWA** per confrontare i modelli AI più recenti degli ultimi 12 mesi, con focus principale su **Claude (Anthropic)**, **Gemini (Google)** e **GPT (OpenAI)** e supporto opzionale attivabile con un clic per **DeepSeek**, **Grok (xAI)** e **Meta (Muse / Llama)**.

## Funzionalità principali

- **Classifica dinamica dal migliore al peggiore** con podio Top 3, punteggio AInfo (0–100), barre di breakdown e spiegazione sintetica di ogni risultato.
- **Parametri Semplici** (7 sottocategorie d’uso pronte all’uso):
  - *Attività quotidiane & risposte veloci*
  - *Creare un'App da zero & Coding complesso*
  - *Ragionamento profondo, matematica & logica*
  - *Analisi documenti lunghi & ricerca*
  - *Scrittura, copy & contenuti*
  - *Automazioni & Agenti ad alto volume (Budget)*
  - *Multimodale (Immagini, Audio & Video)*
- **Parametri Complessi**:
  - 7 slider pesi personalizzabili (Ragionamento, Coding, Qualità, Costo, Latenza TTFT, Velocità tok/s, Finestra Contesto) + salvataggio preset locali.
  - **Simulatore costo reale / task** con calcolo automatico dei *thinking token* nascosti fatturati come output e sconto prompt caching.
  - Vincoli rigidi (prezzo max input/output, latenza massima, velocità minima, contesto minimo, visione, audio/video, caching, open-weight).
- **Livelli di ragionamento completi**: `Low`, `Medium`, `High`, `Extra High` e confronto unificato `Tutti` i livelli.
- **4 viste interattive**:
  1. **Classifica**: Podio Top 3 + lista ordinata #1..#N.
  2. **Matrice Livelli**: Heatmap di tutti i modelli su Low / Medium / High / Extra High.
  3. **Grafico 2D**: Scatter plot SVG interattivo con **Frontiera di Pareto** e tooltip.
  4. **Confronto**: Testa a testa fino a 4 combinazioni Modello @ Livello con grafico **Radar a 7 assi**.
- **Dataset curato Dicembre 2026 + Editor interno + Sync Live OpenRouter** (via proxy CORS-safe integrato in `server.py`).
- **Zero dipendenze esterne**: nessuna installazione `npm` o build richiesta.

## Avvio rapido

Su **Windows** (PowerShell / Prompt dei comandi):

```powershell
cd C:\Users\roberto\.gemini\antigravity\scratch\ainfo
python server.py
```

Su **WSL / Linux**:

```bash
cd /mnt/c/Users/roberto/.gemini/antigravity/scratch/ainfo
python3 server.py
```

Poi apri il browser su **http://127.0.0.1:8765**.

Per cambiare porta:

```bash
python3 server.py 9000
```

## Installazione come PWA

Una volta aperta nel browser (Chrome/Edge/Safari), usa l’opzione **"Installa app"** / **"Aggiungi alla schermata Home"** per usarla in modalità standalone e anche offline.

## Struttura del progetto

- `index.html` — Shell HTML5 dell'app e PWA manifest
- `css/styles.css` — Design system dark/light responsive
- `js/data/presets.js` — Provider, livelli di ragionamento, dimensioni e sottocategorie
- `js/data/models.js` — Dataset curato 2026 (18 modelli: 13 Claude/Gemini/GPT + 5 opzionali)
- `js/engine/scoring.js` — Motore di scoring puro, costo reale e frontiera di Pareto
- `js/engine/sync.js` — Sincronizzazione prezzi/contesti da OpenRouter
- `js/state/store.js` — Stato centralizzato e persistenza `localStorage`
- `js/components/` — Sidebar, viste e modali di dettaglio/editor
- `server.py` — Server locale Python 3 stdlib + proxy `/api/sync/openrouter`
- `sw.js` & `manifest.json` — Supporto PWA offline
