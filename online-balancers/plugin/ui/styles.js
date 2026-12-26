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
      flex-wrap: nowrap !important;
      justify-content: flex-end !important;
      align-items: center !important;
      margin-left: auto;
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
        width: auto;
        min-width: 0;
        flex: 0 0 auto;
        align-items: center;
        margin-left: auto;
      }
      .online-page .online-filters-row .online-filter-row {
        margin-left: 0;
        justify-content: flex-end !important;
        flex-wrap: nowrap !important;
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

      @media (max-width: 1100px) {
        .online-page .online-search-toolbar {
          flex-wrap: wrap !important;
        }

        /* Single home for the filter row: full width, left-aligned, horizontal scroll. */
        .online-page .online-filters-row,
        .online-page .online-filters-row .online-filter-row {
          width: 100%;
          margin-left: 0;
          justify-content: flex-start !important;
          overflow-x: auto;
          overscroll-behavior-x: contain;
        }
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
