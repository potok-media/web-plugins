import { injectHostCss } from './sdk.js';

/**
 * Install custom CSS for the search-source settings layout.
 * Safe to call multiple times — guarded by module-level flag.
 */
let installed = false;

export function installStyles() {
  if (installed) return;
  installed = true;

  injectHostCss('potok-torrents-settings', `
    .potok-torrents-settings {
      width: min(100%, 640px);
      margin-inline: auto;
      container-type: inline-size;
      gap: 30px !important;
      color: var(--text-primary);
    }

    .potok-torrents-settings .potok-vstack,
    .potok-torrents-settings .potok-input-group,
    .potok-torrents-settings .ui-field {
      border: 0;
      padding: 0;
      margin: 0;
      width: 100%;
      min-width: 0;
      max-width: none;
      background: none;
      box-shadow: none;
    }

    .potok-torrents-settings .pt-section {
      gap: 14px !important;
      align-items: stretch;
    }
    .potok-torrents-settings .pt-heading {
      font-size: 18px;
      font-weight: 600;
      line-height: 1.35;
      letter-spacing: -.02em;
      margin: 0 0 2px;
      color: var(--text-primary);
    }

    .potok-torrents-settings .ui-field,
    .potok-torrents-settings .potok-select-wrap--relative {
      display: grid;
      grid-template-columns: 172px minmax(0, 1fr);
      gap: 16px;
      align-items: center;
    }
    .potok-torrents-settings :is(.ui-field__label, .potok-label) {
      margin: 0;
      font-size: 14px;
      font-weight: 500;
      line-height: 1.4;
      color: var(--text-primary);
    }
    .potok-torrents-settings :is(.ui-input, .potok-select) {
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
      height: 38px;
      min-height: 38px;
      padding: 0 12px;
      border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
      border-radius: 8px;
      background: color-mix(in srgb, var(--text-primary) 4%, transparent);
      font-size: 14px;
      font-weight: 400;
      color: var(--text-primary);
      box-shadow: none;
      justify-content: space-between;
    }
    .potok-torrents-settings :is(.ui-input, .ui-btn):focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .potok-torrents-settings :is(.pt-note, .pt-warning) {
      color: var(--text-secondary);
      font-size: 13px;
      line-height: 1.45;
      white-space: normal;
      text-wrap: pretty;
    }
    .potok-torrents-settings .pt-warning { color: var(--warning, var(--text-primary)); }
    .potok-torrents-settings .pt-section > :is(.pt-note, .pt-warning, .pt-disclosure, .pt-connection) {
      margin-left: 188px;
      width: auto;
      margin-top: -5px;
    }
    .potok-torrents-settings :is(.pt-connection, .pt-actions) {
      display: flex;
      flex-direction: row;
      align-items: center;
      flex-wrap: wrap;
      justify-content: flex-start;
      gap: 10px !important;
    }
    .potok-torrents-settings .pt-actions { justify-content: flex-end; }
    .potok-torrents-settings .ui-btn:not(.potok-select) {
      width: auto;
      min-height: 36px;
      padding: 6px 13px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 500;
      box-shadow: none;
    }
    .potok-torrents-settings .ui-btn.pt-check {
      border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
      min-height: 34px;
      font-size: 13px;
    }
    .potok-torrents-settings .ui-btn.pt-save {
      background: var(--text-primary);
      color: var(--bg-surface);
      border: none;
    }
    .potok-torrents-settings .ui-btn.pt-save:hover:not(:disabled) { opacity: .88; }
    .potok-torrents-settings .ui-btn:disabled { opacity: .48; }
    .potok-torrents-settings .ui-btn:is(.pt-disclosure, .pt-clear) {
      padding: 0;
      min-height: 26px;
      font-size: 13px;
      align-self: flex-start;
      color: var(--text-secondary);
      background: none;
      border: 0;
    }
    .potok-torrents-settings .ui-btn:is(.pt-disclosure, .pt-clear):hover {
      color: var(--text-primary);
      text-decoration: underline;
    }
    .potok-torrents-settings .pt-secret { position: relative; }
    .potok-torrents-settings .pt-secret:has(.pt-clear) input { padding-right: 84px; }
    .potok-torrents-settings .pt-clear { position: absolute; right: 12px; bottom: 6px; }

    @container (max-width: 520px) {
      .potok-torrents-settings .ui-field,
      .potok-torrents-settings .potok-select-wrap--relative {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
      }
      .potok-torrents-settings .pt-section > :is(.pt-note, .pt-warning, .pt-disclosure, .pt-connection) {
        margin-left: 0;
      }
      .potok-torrents-settings :is(.ui-input, .potok-select) { height: 40px; font-size: 16px; }
      .potok-torrents-settings .pt-clear { bottom: 7px; }
      .potok-torrents-settings .pt-actions .ui-btn { min-height: 40px; padding-inline: 10px; }
    }

  `);
}
