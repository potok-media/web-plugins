import { PotokSDK } from './sdk.js';

export function installStyles() {
  PotokSDK.ui.injectHostCss('online-page', `
    .online-page {
      width: 100%;
      min-width: 0;
      --online-line: color-mix(in srgb, var(--text-primary) 12%, transparent);
    }

    .online-page .online-shell {
      width: 100%;
      max-width: var(--wide-shell-max-width);
      margin: 0 auto;
    }

    .overlay-panel--modal.online-account-modal {
      width: min(38rem, calc(100vw - (2 * var(--space-l, 1.25rem))));
      max-width: none;
      padding: var(--space-xl, 1.5rem);
      gap: var(--space-l, 1.25rem);
      box-sizing: border-box;
    }

    .online-account-modal > .overlay-title {
      padding: 0;
    }

    /* ── Activation code ─────────────────────────── */

    .online-activation-code {
      font-family: 'SF Mono', 'Fira Code', 'Cascadia Code', 'JetBrains Mono', monospace;
      font-size: 1.5rem;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-align: center;
      color: var(--text-primary);
      padding: var(--space-m) var(--space-l);
      background: var(--bg-surface-highest);
      border-radius: var(--radius-s);
      user-select: all;
      cursor: text;
      min-width: 8rem;
      flex: 1 1 auto;
      min-height: 0;
    }

    .online-activation-link {
      color: var(--accent);
      font: var(--font-metadata);
      text-decoration: underline;
      text-underline-offset: 2px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1 1 auto;
      min-width: 0;
    }

    .online-activation-link:hover {
      opacity: 0.8;
    }

    .online-polling-spinner {
      width: 1rem;
      height: 1rem;
      border: 2px solid var(--border-color);
      border-top-color: var(--accent);
      border-radius: var(--radius-full);
      animation: online-spin 1s linear infinite;
      flex-shrink: 0;
    }

    @keyframes online-spin {
      to { transform: rotate(360deg); }
    }

    .online-confirm-btn {
      width: 100%;
    }

    .online-account-list,
    .online-account-provider {
      width: 100%;
      min-width: 0;
    }

    .online-account-card {
      width: 100%;
      min-width: 0;
      border-radius: var(--radius-m);
      background: var(--bg-surface);
      box-shadow: none;
    }

    .online-account-actions {
      width: 100%;
      flex-wrap: wrap !important;
      justify-content: flex-end !important;
    }

    @media (max-width: 720px) {
      .overlay-panel--modal.online-account-modal {
        width: calc(100vw - (2 * var(--space-s, 0.5rem)));
        padding: var(--space-l, 1.25rem);
      }
    }

    .online-page .online-filter-row {
      width: auto;
      flex: 0 1 auto;
      min-width: 0;
      flex-wrap: wrap !important;
      justify-content: flex-start !important;
      align-items: center !important;
      margin: 0;
    }

    .online-page .online-filter-control {
      flex: 0 0 auto;
      align-items: center !important;
      white-space: nowrap;
    }

    .online-page .online-filter-label {
      color: var(--text-secondary);
      font: var(--font-metadata);
    }

    .online-page .online-filter .filter-btn-trigger-relative {
      width: 100%;
      min-height: 2.5rem;
      padding: var(--space-xs) var(--space-s);
      justify-content: space-between;
    }

    .online-page .online-filter .filter-btn-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .online-page .online-filter-source { width: 8.5rem; }
    .online-page .online-filter-quality { width: 6.75rem; }
    .online-page .online-filter-voice { width: 10rem; }

      .online-page .online-header { width: 100%; align-items: center; flex-wrap: wrap; flex: 0 0 auto; }
      .online-page .online-brand { flex: 0 0 auto; font-size: 1.5rem; font-weight: 700; letter-spacing: -.025em; }
      .online-page .online-brand .potok-text { font: inherit; }
      .online-page .online-accounts-button { flex: none; margin-left: auto; border-radius: var(--radius-full); }
      .online-page .online-brand-base { color: var(--text-primary); }
      .online-page .online-brand-accent { color: var(--accent); }
      .online-page .online-query-pill {
        flex: 1 1 0; min-width: 0;
        display: flex; align-items: center; gap: .5rem;
        border-inline-start: 1px solid var(--online-line);
        padding-inline-start: 1rem;
        color: var(--text-secondary);
      }
      .online-page .online-query-pill-text {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        min-width: 0;
        color: var(--text-secondary);
      }
      .online-page .online-filters-row {
        width: 100%;
        min-width: 0;
        flex: 0 0 auto;
        align-items: center;
      }

      /* Compact search telemetry: no card surface, provider details stay behind one control. */
      .online-page .online-search-toolbar {
        width: 100%;
        min-width: 0;
        min-height: 2.5rem;
        padding-bottom: var(--space-m);
        border-bottom: 1px solid var(--online-line);
        flex-wrap: wrap !important;
        align-items: center !important;
        justify-content: space-between !important;
      }

      .online-page .online-search-summary {
        min-width: 0;
        flex: 1 1 auto;
        align-items: center !important;
        flex-wrap: wrap !important;
      }

      .online-page .online-search-summary-stack {
        min-width: 0;
        flex: 1 1 auto;
        align-items: flex-start !important;
      }

      .online-page .online-search-wait-message {
        color: var(--text-secondary);
        font-size: 0.75rem;
        font-variant-numeric: tabular-nums;
      }

      .online-page .online-search-spinner {
        display: inline-block;
        width: 0.875rem;
        height: 0.875rem;
        flex: 0 0 auto;
        border: 2px solid var(--border-color);
        border-top-color: var(--accent);
        border-radius: var(--radius-full, 999px);
        animation: online-spin 0.8s linear infinite;
      }

      .online-page .online-search-complete-icon {
        width: 0.875rem;
        height: 0.875rem;
        flex: 0 0 auto;
        color: var(--success);
      }

      .online-page .online-search-complete-icon .sdk-btn-mask-icon {
        width: 0.875rem !important;
        height: 0.875rem !important;
      }

      .online-page .online-search-summary-text {
        min-width: 0;
        flex: 0 1 auto;
        color: var(--text-primary);
        font-size: 0.8125rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        white-space: normal;
        overflow-wrap: anywhere;
      }

      .online-page .online-search-progress {
        width: 9rem;
        max-width: 9rem;
        min-width: 4rem;
        flex: 0 1 9rem;
      }

      .online-page .online-search-progress .sdk-progress-track {
        height: 2px;
        background: var(--bg-surface-highest);
      }

      .online-page .online-search-stat {
        flex: 0 0 auto;
        color: var(--text-secondary);
        font-size: 0.75rem;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .online-page .online-search-stat-error {
        color: var(--warning);
      }

      .online-page .online-source-details {
        flex: 0 0 auto;
      }

      .online-page .online-source-details .sdk-dropdown-trigger {
        min-height: 2rem;
        padding: 0 0.5rem;
        border-radius: var(--radius-s, 0.5rem);
        color: var(--text-secondary);
        font-size: 0.75rem;
      }

      .online-page .online-source-details .sdk-dropdown-menu {
        left: auto;
        right: 0;
        width: min(24rem, calc(100vw - 3rem));
        max-height: 14rem;
        overflow-y: auto;
      }

    .online-page .online-workspace {
      --online-muted: color-mix(in srgb,var(--text-secondary) 82%,var(--text-primary));
      --online-wash: color-mix(in srgb,var(--text-primary) 7%,transparent);
      --online-cols: 2.75rem minmax(0,1.3fr) minmax(0,1fr) minmax(5rem,.48fr) 1.25rem;
      padding-bottom: .5rem;
    }
    .online-page :is(.online-workspace,.online-comparison,.online-source-list,.online-related,.online-identity,.online-provider,.online-related-copy,.online-workspace .potok-text) {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .online-page .online-hero {
      position: relative;
      padding-block: 1.25rem;
      align-items: center !important;
      overflow: hidden;
    }
    .online-page .online-backdrop {
      pointer-events: none;
      position: absolute;
      inset: 0 0 0 auto;
      width: 66%;
      height: 100%;
      opacity: .52;
      mask-image: linear-gradient(90deg,transparent,#000 70%,transparent),linear-gradient(transparent,black 25%,black 65%,transparent);
      mask-composite: intersect;
    }
    .online-page :is(.online-backdrop,.online-art) img {
      width: 100%; height: 100%; object-fit: cover; object-position: center 32%;
    }
    .online-page :is(.online-no-art,.online-art) {
      position: relative;
      flex: none;
      width: clamp(7rem,10vw,10.5rem);
      aspect-ratio: 2/3;
      overflow: hidden;
      border-radius: var(--radius-m);
      background: var(--online-wash);
      display:grid;
      place-items:center;
    }
    .online-page .online-identity { position:relative; max-width: 38rem; }
    .online-page .online-title {
      font-size:clamp(2rem,3.8vw,4rem);
      line-height:1.07; letter-spacing:-.04em; font-weight:750;
      text-wrap:balance;
    }
    .online-page :is(.online-kicker,.online-note,.online-tab-active.ui-btn) { color:var(--accent); font-weight:650; }
    .online-page :is(.online-kicker,.online-secondary,.online-note,.online-columns) { font-size:.875rem; }
    .online-page :is(.online-secondary,.online-original,.online-columns,.online-next) { color:var(--online-muted); }
    .online-page .online-comparison { align-items:flex-start !important; }
    .online-page .online-source-list { flex:1; }
    .online-page .online-source-heading { align-items:center !important; flex-wrap:wrap; min-height:44px; }
    .online-page .online-section-name { font-size:1.5rem; letter-spacing:-.025em; font-weight:700; }
    .online-page .online-all { margin-inline-start:auto; }
    .online-page :is(.online-all,.online-clear,.online-tab,.online-filter-control .ui-btn,.online-back,.online-accounts-button),
    .online-player-nav .ui-btn { min-height:44px; }
    .online-page .online-tabs { flex-wrap:wrap; align-items:center; }
    .online-page .online-tab.ui-btn {
      border:0; border-radius:0; background:transparent; min-width:44px; padding:0 .5rem;
    }
    .online-page .online-tab-active.ui-btn { box-shadow:inset 0 -2px currentColor; }
    .online-page .online-columns,
    .online-page .online-source-row {
      display:grid;
      grid-template-columns:var(--online-cols);
      padding:.875rem;
      align-items:center;
      column-gap:1rem !important;
    }
    .online-page .online-columns { border-block:1px solid var(--online-line); margin-top:.625rem; }
    .online-page .online-columns > :first-child { grid-column:2; }
    .online-page :is(.online-source-row,.online-related-item) {
      position:relative;
      border-radius:var(--radius-m);
      min-height:4.625rem;
    }
    .online-page .online-monogram {
      display:grid;place-items:center;grid-template:100% / 100%;
      width:2.625rem;height:2.625rem;
      font-size:1.0625rem;font-weight:700;
      background:color-mix(in srgb,var(--mark-color,var(--accent)) 14%,transparent);
      color:color-mix(in srgb,var(--mark-color,var(--accent)) 72%,var(--text-primary));
      border-radius:.75rem;
    }
    .online-page .online-tone-1 { --mark-color:#9c8bff; }
    .online-page .online-tone-2 { --mark-color:#45bea6; }
    .online-page .online-tone-3 { --mark-color:#eea152; }
    .online-page :is(.online-tone-eneyida,.online-tone-lordfilm,.online-tone-videohub):has(img) { background:#f2f4f7; }
    .online-page :is(.online-tone-kodik,.online-tone-rutubemovie,.online-tone-filmix,.online-tone-anidub,
      .online-tone-animeon,.online-tone-animelib,.online-tone-rezka,.online-tone-redheadsound):has(img) {
      background:#202633;
    }
    .online-page .online-monogram > * { grid-area:1 / 1; }
    .online-page .online-monogram:has(img) .online-initials { visibility:hidden; }
    .online-page .online-monogram .online-provider-logo {
      width:76%; height:76%; overflow:hidden; border-radius:.4rem;
    }
    .online-page .online-provider-logo img { width:100%; height:100%; display:block; }
    .online-page .online-tone-lordfilm .online-provider-logo { width:94%; }
    .online-page .online-provider-logo:has(.sdk-img-placeholder) { display:none; }
    .online-page :is(.online-provider-name,.online-related-name) { font-weight:650; line-height:1.35; }
    .online-page .online-uhd {
      color:color-mix(in srgb,#c493ff 74%,var(--text-primary));
      background:color-mix(in srgb,#c493ff 14%,transparent);
      padding:.1875rem .5rem; border-radius:var(--radius-s); font-weight:700; justify-self:start;
    }
    .online-page .online-subrow { margin-inline-start:1rem; background:var(--online-wash); }
    .online-page .online-pinned {
      background:color-mix(in srgb,var(--accent) 12%,transparent);
      box-shadow:inset 3px 0 var(--accent);
    }
    .online-page .online-related { flex:0 0 clamp(16rem,26vw,25rem); }
    .online-page .online-related .online-section-name { font-size:1.125rem; padding:.625rem; }
    .online-page .online-related-item { align-items:center !important; padding:.625rem; }
    .online-page .online-related-item :is(.online-art,.online-no-art) { width:4rem; }
    .online-page :is(.online-source-hit,.online-related-hit).ui-btn {
      position:absolute; inset:0; width:100%; height:100%; overflow:hidden;
      color:transparent; background:transparent; padding:0; border-radius:inherit;
    }
    .online-page :is(.online-source-hit,.online-related-hit) > span { position:absolute; clip-path:inset(50%); }
    .online-page :is(.online-source-hit,.online-related-hit):focus-visible { box-shadow:var(--kit-focus-ring); }
    @media (hover:hover) {
      .online-page :is(.online-source-row,.online-related-item):hover { background:var(--online-wash); }
    }
    .online-player-page {
      min-width:0;
      --online-nav-height:calc(56px + env(safe-area-inset-top,0px));
    }
    .online-player-page:has(.streams-page-layout--mobile-fullscreen) .online-player-nav {
      position:fixed;
      inset:0 0 auto;
      height:var(--online-nav-height);
      padding:env(safe-area-inset-top,0px) .5rem 0;
      background:var(--bg-window);
      justify-content:space-between;
      flex-wrap:nowrap;
    }
    .online-player-page .online-playback-workspace.streams-page-layout--mobile-fullscreen {
      top:var(--online-nav-height) !important;
      height:calc(100dvh - var(--online-nav-height)) !important;
      min-height:0 !important;
    }
    .online-player-nav {
      align-items:center !important;
      flex-wrap:wrap;
      margin-bottom:calc(var(--space-xl) + .75rem);
    }
    .online-player-nav .online-switch { margin-inline-start:auto; }
    @media (max-width: 68rem) {
      .online-page .online-comparison { flex-direction:column; align-items:stretch !important; gap:1rem !important; }
      .online-page .online-related { flex:auto; }
      .online-page .online-related-list {
        flex-direction:row; flex-wrap: nowrap !important; overflow-x: auto;
        scroll-snap-type:x proximity; padding-bottom:.5rem;
      }
      .online-page .online-related-item { flex:0 0 min(78vw,18rem); scroll-snap-align:start; }
    }
    @media (max-width: 46rem) {
      .online-page .online-workspace { gap:.625rem !important; }
      .online-page .online-hero { padding-block:.375rem; gap:.875rem !important; }
      .online-page .online-hero :is(.online-art,.online-no-art) { width:24vw; }
      .online-page .online-backdrop { opacity:.22; }
      .online-page .online-title { font-size:clamp(1.375rem,6.6vw,2rem); }
      .online-page .online-original { font-size:.8125rem; }
      .online-page .online-section-name { font-size:1.25rem; }
      .online-page .online-filter-row { width:100%; }
      .online-page .online-tabs { width:100%; }
      .online-page .online-source-list .online-filter-control { flex:1 1 40%; min-width:0; flex-direction:column; align-items:stretch !important; }
      .online-page .online-source-list .online-filter { width:100%; }
      .online-page .online-columns { display:none; }
      .online-page .online-source-row {
        grid-template-columns:2.25rem minmax(0,1fr) auto 1rem;
        grid-template-areas:"logo provider quality next" "logo audio quality next";
        gap:.125rem .625rem !important; padding:.75rem .5rem;
      }
      .online-page .online-monogram { grid-area:logo; width:2.25rem; height:2.25rem; }
      .online-page .online-provider { grid-area:provider; }
      .online-page .online-resolution { grid-area:quality; max-width:22vw; font-size:.875rem; }
      .online-page .online-audio { grid-area:audio; color:var(--online-muted); font-size:.8125rem; }
      .online-page .online-next { grid-area:next; }
      .online-player-nav .ui-btn,.online-page .online-header .ui-btn { font-size:.8125rem; padding-inline:.5rem; }
      .online-player-nav { margin-bottom:calc(var(--space-m) + .75rem); }
    }

      /* Badges: small uppercase text labels next to the title — no boxes. */
      .online-page .online-badge-adult,
      .online-page .online-badge-adult * {
        background: transparent !important;
        color: var(--error, #ed6868) !important;
        box-shadow: none !important;
        font-size: 0.625rem !important;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        padding: 0 2px !important;
        border-radius: 0 !important;
        line-height: inherit;
      }

      /* Poster grid cards (the classic results view). */
      .online-page .online-results-grid {
        width: 100%;
        align-items: start;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 10.75rem), 1fr)) !important;
        gap: var(--space-xl) var(--space-m) !important;
      }
      .online-page .online-grid-card {
        position: relative;
        width: 100%;
        min-width: 0;
        flex: 0 0 auto;
        gap: .375rem !important;
      }
      .online-page .online-grid-poster-wrap {
        position: relative;
        width: 100%;
        aspect-ratio: 2 / 3;
        flex: 0 0 auto;
        margin-bottom: .25rem;
        border-radius: var(--radius-m);
        overflow: hidden;
        background: var(--bg-surface);
      }
      .online-page .online-grid-fallback {
        width: 100%;
        height: 100%;
        padding: 1rem;
        align-items: center !important;
        justify-content: center !important;
        color: var(--text-secondary);
        background: color-mix(in srgb, var(--accent) 7%, var(--bg-surface));
      }
      .online-page .online-fallback-title {
        text-align: center;
        font-weight: 600;
        text-wrap: balance;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-line-clamp: 4;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .online-page .online-grid-provider-badge {
        position: absolute !important;
        top: 0.375rem;
        right: 0.375rem;
        background: rgba(10, 11, 16, 0.72) !important;
        color: white !important;
        box-shadow: none !important;
        max-width: calc(100% - .75rem);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 0.6875rem !important;
        font-weight: 600;
        letter-spacing: 0.02em;
        padding: 2px 8px !important;
        border-radius: var(--radius-s) !important;
        line-height: 1.4;
        backdrop-filter: blur(4px);
      }
      .online-page .online-grid-poster {
        width: 100%;
        aspect-ratio: 2 / 3;
        object-fit: cover;
        display: block;
        flex: 0 0 auto;
      }
      .online-page .online-grid-title-row { width: 100%; min-width: 0; align-items: baseline !important; }
      .online-page .online-grid-title {
        font-weight: 600; font-size: .9375rem;
        line-height: 1.3;
        min-width: 0;
        overflow: hidden;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }
      .online-page .online-grid-providers {
        width: 100%;
        color: var(--text-secondary);
        font-size: 0.75rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .online-page .online-grid-meta {
        font-size: .8125rem; color: var(--text-secondary); width: 100%;
        overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
      }
      .online-page .online-grid-hit {
        position: absolute;
        inset: 0;
        width: 100% !important;
        height: 100% !important;
        opacity: 0 !important;
        overflow: hidden;
        cursor: pointer;
        border-radius: var(--radius-m, 0.75rem);
      }
      .online-page .online-grid-card:focus-within .online-grid-poster-wrap,
      .online-page .online-result-selected .online-grid-poster-wrap {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      @media (hover: hover) {
        .online-page .online-grid-card:hover .online-grid-title { color: var(--accent); }
      }
      @media (prefers-reduced-motion: no-preference) and (hover: hover) {
        .online-page .online-grid-poster { transition: transform 180ms ease-out; }
        .online-page .online-grid-card:hover .online-grid-poster { transform: scale(1.035); }
      }
      .online-page .online-grid-card-skeleton {
        pointer-events: none;
      }
      .online-page .online-grid-poster-skeleton {
        width: 100%;
        aspect-ratio: 2 / 3;
        flex: 0 0 auto;
      }
      .online-page .online-grid-poster-skeleton .sdk-skeleton,
      .online-page .online-grid-title-skeleton .sdk-skeleton,
      .online-page .online-grid-provider-skeleton .sdk-skeleton,
      .online-page .online-grid-meta-skeleton .sdk-skeleton {
        display: block;
        width: 100%;
        height: 100%;
      }
      .online-page .online-grid-title-skeleton,
      .online-page .online-grid-provider-skeleton,
      .online-page .online-grid-meta-skeleton {
        flex: 0 0 auto;
      }

    @media (max-width: 720px) {
      .online-page .online-header { gap: .625rem !important; }
      .online-page .online-brand { font-size: 1.25rem; }
      .online-page .online-query-pill {
        order: 1; flex-basis: 100%; border: 0; padding: 0;
      }
      .online-page .online-results-grid {
        grid-template-columns: repeat(auto-fill, minmax(min(100%, max(8rem, 27vw)), 1fr)) !important;
        gap: 1.25rem .75rem !important;
      }
      .online-page .online-filter-control {
        flex: 1 1 0;
        min-width: 0;
        flex-direction: column !important;
        align-items: stretch !important;
        justify-content: flex-start !important;
        gap: .375rem !important;
      }
      .online-page .online-filter-label { font-size: .75rem; }

      .online-page .online-filter-row {
        gap: var(--space-s) !important;
        align-items: center !important;
      }

      .online-page .online-filter-source,
      .online-page .online-filter-quality,
      .online-page .online-filter-voice {
        width: auto;
        max-width: 100%;
        min-width: 0;
      }

      .online-page .online-filter .filter-btn-trigger-relative {
        width: 100% !important;
        min-width: 0;
      }

      .online-page .online-search-summary {
        width: 100%;
        flex-wrap: wrap !important;
      }

      .online-page .online-search-summary-text { flex: 1 1 calc(100% - 2rem); }

      .online-page .online-search-progress {
        flex: 1 1 6rem;
      }
    }
  `);
}
