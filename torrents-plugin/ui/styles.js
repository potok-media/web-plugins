// Web 93be3d8: src/styles/media.css, ui.css and loading.css (imported by src/index.css).
// The SDK adds the plugin scope. Keep this layer local to the torrent page as
// the same plugin also contributes controls to the host's settings and details.
// VStack/HStack with spacing: 0 emit an inline gap, hence the gap overrides.
export const torrentPageCss = `
.potok-torrent-page {
  --streams-page-max-width: 100rem;
  --streams-page-gutter: 1rem;
  position: relative;
  display: block;
  flex: 0 0 auto;
  --torrent-inset: var(--space-xl);
  width: auto;
  align-self: stretch;
  margin: calc(-1 * var(--torrent-inset));
  height: calc(100dvh - var(--topbar-height));
  min-height: 0;
  overflow: hidden;
  color: var(--text-primary);
  background-color: var(--bg-window);
}
.potok-torrent-page :where(.potok-hstack, .potok-vstack) { gap: 0; }
.potok-torrent-page :where(.potok-text) { font: inherit; color: inherit; }
.potok-torrent-page .streams-page-layout { position: relative; height: 100%; min-height: 0; overflow: hidden; }
.potok-torrent-page .sdk-inline-player { width: 100%; margin: 0; }
.potok-torrent-page .streams-poster-image { height: 100%; width: 100%; }
.potok-torrent-page .streams-page-backdrop {
  position: absolute;
  inset: 0 -4rem;
  filter: blur(5rem) brightness(0.18) saturate(0.85);
  opacity: 0.52;
  pointer-events: none;
}
.potok-torrent-page .streams-page-backdrop img { object-position: center top; }
.potok-torrent-page .streams-page-shell {
  position: relative;
  width: min(calc(100% - 2 * var(--streams-page-gutter)), var(--streams-page-max-width));
  margin-inline: auto;
  padding-block: 0;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.potok-torrent-page .streams-browser-layout {
  position: relative;
  display: grid;
  grid-template-columns: 22.5rem minmax(0, 1fr);
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
.potok-torrent-page .streams-page-sidebar {
  display: flex;
  flex-direction: column;
  align-self: start;
  width: 22.5rem;
  min-width: 22.5rem;
  height: 100%;
  max-height: 100%;
  padding: var(--space-xl) var(--space-l);
  overflow: hidden;
  border-right: 1px solid var(--glass-a08);
  background: rgba(13, 14, 18, 0.55);
  -webkit-backdrop-filter: var(--blur-glass);
  backdrop-filter: var(--blur-glass);
}
.potok-torrent-page .streams-sidebar-poster {
  width: 100%;
  aspect-ratio: 2 / 3;
  margin-bottom: 1.25rem;
  overflow: hidden;
  border: 1px solid var(--glass-a12);
  border-radius: var(--radius-l);
  box-shadow: 0 0.75rem 2.25rem var(--scrim-5);
  background: var(--bg-surface-high);
}
.potok-torrent-page .sdk-image img { display: block; width: 100%; height: 100%; object-fit: cover; }
.potok-torrent-page .streams-sidebar-title {
  margin: 0 0 0.375rem;
  color: var(--text-primary);
  font: var(--font-title2);
  font-weight: 800;
  line-height: 1.25;
  letter-spacing: -0.02em;
}
.potok-torrent-page .streams-sidebar-subtitle {
  margin: 0 0 0.875rem;
  display: -webkit-box;
  overflow: hidden;
  color: var(--text-secondary);
  font: var(--font-caption-bold);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
}
.potok-torrent-page .streams-sidebar-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.625rem !important;
  margin-bottom: 0.5rem;
}
.potok-torrent-page :is(.rating-badge, .kp-rating-badge) {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem !important;
  padding: 0.1875rem 0.5rem;
  border-radius: var(--radius-s);
  font-weight: bold;
  background: var(--accent);
  color: var(--text-accent);
}
.potok-torrent-page .rating-badge .streams-star { color: inherit; }
.potok-torrent-page .streams-star svg { fill: currentColor; }
.potok-torrent-page .kp-rating-badge { background: var(--error); color: white; }
.potok-torrent-page .media-glass-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem 0.375rem;
  background: var(--kit-surface-glass);
  backdrop-filter: var(--blur-glass);
  border: 0.5px solid var(--glass-a15);
  color: white;
  border-radius: 0.375rem;
  font: var(--font-caption-bold);
  font-size: 0.65625rem;
}
.potok-torrent-page .streams-sidebar-overview {
  flex: 1;
  min-height: 0;
  margin: 0.875rem 0 0;
  padding-right: 0.5rem;
  overflow-y: auto;
  color: var(--text-secondary);
  font: var(--font-body);
  line-height: 1.6;
  scrollbar-color: var(--glass-a15) transparent;
  scrollbar-width: thin;
}
.potok-torrent-page .streams-page-content {
  position: relative;
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: var(--space-xl);
}
.potok-torrent-page :is(.streams-scroll-area, .stream-list-container) {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.potok-torrent-page .stream-list-container { flex: 1; overflow: hidden; gap: var(--space-m) !important; }
.potok-torrent-page .streams-results-list {
  display: block;
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0.75rem 1rem 1rem;
  margin: 0.625rem -1rem 0;
}
.potok-torrent-page .streams-results-track {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  gap: 0.75rem !important;
}
.potok-torrent-page .streams-results-list::-webkit-scrollbar { width: 0.375rem; }
.potok-torrent-page .streams-results-list::-webkit-scrollbar-track { background: var(--glass-a02); border-radius: var(--radius-full); }
.potok-torrent-page .streams-results-list::-webkit-scrollbar-thumb { background: var(--glass-a12); border-radius: var(--radius-full); }
.potok-torrent-page .streams-results-list::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.25); }

/* SDK Button renders a mask icon and a separate span for its label. */
.potok-torrent-page .streams-results-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-m);
  position: relative;
  padding-top: 0.375rem;
}
.potok-torrent-page .streams-results-count { font-weight: bold; color: var(--text-primary); font-size: 0.9375rem; }
.potok-torrent-page .streams-header-actions { display: flex; align-items: center; gap: var(--space-m) !important; }
.potok-torrent-page :is(.filter-btn-trigger, .filter-btn-trigger-relative, .stream-empty-retry) {
  min-height: 2.5rem;
  height: auto;
  padding: 0.625rem 1.125rem;
  gap: var(--kit-gap-inline);
  border-radius: var(--button-radius);
  background: color-mix(in srgb, var(--kit-surface-raised) 80%, transparent);
  color: var(--kit-text);
  backdrop-filter: var(--blur-glass);
}
@media (hover: hover) {
  .potok-torrent-page :is(.filter-btn-trigger, .filter-btn-trigger-relative, .stream-empty-retry):hover:not(:disabled) {
    background: var(--kit-surface-overlay);
  }
}
.potok-torrent-page :is(.streams-sidebar-back-btn, .streams-header-back, .modal-close-btn, .torrent-loading-modal__close) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--kit-text);
  width: 2.5rem;
  height: 2.5rem;
  min-height: 0;
  border-radius: calc(var(--radius-m) + var(--kit-gap-tight) / 2);
}
.potok-torrent-page .ui-btn > span:empty:not(.sdk-btn-mask-icon) { display: none; }
.potok-torrent-page .streams-sidebar-back-btn {
  flex: 0 0 2.5rem;
  margin-bottom: 1.5rem;
  border: 1px solid var(--glass-a05);
  border-radius: 50%;
  background: var(--glass-a08);
  color: var(--text-primary);
}
.potok-torrent-page .streams-sidebar-back-btn:hover:not(:disabled) { background: var(--glass-a15); transform: scale(1.05); }
.potok-torrent-page .streams-header-back,
.potok-torrent-page .streams-mobile-media-header { display: none; }
.potok-torrent-page .streams-header-actions :is(.filter-btn-trigger, .filter-btn-trigger-relative) {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  width: auto;
  padding: 0.625rem 1rem;
  border-radius: 0.625rem;
}
.potok-torrent-page :is(.streams-header-actions, .popover-item) .sdk-btn-mask-icon {
  width: 0.875rem !important;
  height: 0.875rem !important;
}
.potok-torrent-page :is(.filter-btn-text--countdown, .streams-header-actions > .filter-btn-trigger) { font-variant-numeric: tabular-nums; }
.potok-torrent-page :is(.filter-btn-trigger-relative, .filter-popover-wrapper) { position: relative; }
.potok-torrent-page .filter-popover-wrapper > .ui-btn::after {
  content: "";
  width: 0.875rem;
  height: 0.875rem;
  background: currentColor;
  mask: url(/assets/icons/chevron-down.svg) center / contain no-repeat;
}
.potok-torrent-page .filter-badge-dot {
  pointer-events: none;
  position: absolute;
  top: 0.1875rem;
  right: 0.1875rem;
  width: 0.375rem;
  height: 0.375rem;
  background: var(--accent);
  border-radius: 50%;
  box-shadow: 0 0 4px var(--accent);
}
.potok-torrent-page .filter-popover {
  position: absolute;
  top: calc(100% + 0.375rem);
  right: 0;
  background: var(--bg-surface-high);
  backdrop-filter: var(--blur-glass);
  border: var(--glass-border);
  border-radius: 0.625rem;
  box-shadow: var(--shadow-l);
  padding: 0.375rem 0;
  display: flex;
  flex-direction: column;
  min-width: 12.5rem;
  max-height: min(17.5rem, 60dvh);
  overflow-y: auto;
  scrollbar-width: thin;
  animation: potok-torrent-fade var(--timing-fast) ease-out;
}
.potok-torrent-page .filter-popover-menu-sort { width: 12.5rem; }
.potok-torrent-page .filter-popover-menu-filter { min-width: 15rem; padding: 0.75rem; gap: 0.5rem !important; }
.potok-torrent-page :is(.stream-list-container, .streams-page-shell--browser):has(.filter-popover-menu-filter) { overflow: visible; }
/* The menu shadow can extend past the list; keep the card edges clipped. */
.potok-torrent-page .stream-list-container:has(.filter-popover-menu-filter) .streams-results-list {
  margin-inline: 0;
  padding-inline: 0;
}
.potok-torrent-page .filter-popover-item-content { display: flex; align-items: center; gap: 0.5rem; }
.potok-torrent-page .filter-popover-check { color: var(--accent); }
.potok-torrent-page :is(.filter-popover-column, .filter-popover-scroll-area) { display: flex; flex-direction: column; gap: 0.125rem !important; }
.potok-torrent-page :is(.filter-popover-column--scroll, .filter-popover-scroll-area) { max-height: 10rem; overflow-y: auto; scrollbar-width: thin; }
/* The two nested scrollers can shrink to zero in the compact menu.
   Give them room for interaction without shifting the quality buttons. */
.potok-torrent-page .filter-popover-menu-filter:hover :is(.filter-popover-column--scroll, .filter-popover-scroll-area),
.potok-torrent-page :is(.filter-popover-column--scroll, .filter-popover-scroll-area):focus-within { flex-shrink: 0; }
.potok-torrent-page .filter-popover-divider { border-top: var(--glass-border); margin: 0.25rem 0; }
.potok-torrent-page .filter-section-title {
  font-size: 0.625rem;
  font-weight: bold;
  text-transform: uppercase;
  color: var(--text-secondary);
  margin: 0.25rem 0 0.125rem;
  padding: 0 0.5rem;
  letter-spacing: 0.05em;
  opacity: 0.8;
}
.potok-torrent-page .filter-popover-item { flex-shrink: 0; }
.potok-torrent-page .filter-popover-item {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  padding: 0.625rem 1rem;
  min-height: 0;
  border-radius: 0;
  background: transparent;
  cursor: pointer;
  font: var(--font-body-bold);
  font-size: 0.8125rem;
  color: var(--text-secondary);
  transition: var(--transition-interactive);
  white-space: nowrap;
  gap: 0.75rem;
}
.potok-torrent-page .filter-popover-item:hover { background: var(--bg-surface-highest); color: var(--text-primary); }
.potok-torrent-page .filter-popover-item.active { color: var(--text-primary); flex-direction: row-reverse; }
.potok-torrent-page .filter-popover-item.active .sdk-btn-mask-icon { color: var(--accent); }
.potok-torrent-page .filter-popover-item > span:last-child { flex: 1; text-align: left; }
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item {
  display: grid;
  grid-template-columns: 0.875rem minmax(0, 1fr) 0.875rem;
  gap: 0.5rem;
}
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item::before {
  content: "";
  width: 0.875rem;
  height: 0.875rem;
  background: currentColor;
  mask: var(--sort-icon) center / contain no-repeat;
}
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item.active .sdk-btn-mask-icon { grid-area: 1 / 3; }
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item > span:last-child { grid-area: 1 / 2; }
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item:nth-child(1) { --sort-icon: url(/assets/icons/flame.svg); }
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item:nth-child(2) { --sort-icon: url(/assets/icons/calendar.svg); }
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item:nth-child(3) { --sort-icon: url(/assets/icons/arrow-up-circle.svg); }
.potok-torrent-page .filter-popover-menu-sort .filter-popover-item:nth-child(4) { --sort-icon: url(/assets/icons/arrow-down-circle.svg); }
.potok-torrent-page .popover-reset-btn {
  display: block;
  width: 100%;
  text-align: center;
  border: 1px solid var(--error-border);
  background: var(--error-dim);
  color: var(--error);
  padding: 0.375rem 0.75rem;
  border-radius: var(--radius-s);
  font-size: 0.6875rem;
  font-weight: bold;
}
.potok-torrent-page .popover-reset-btn:hover:not(:disabled) { background: var(--error); color: white; border-color: var(--error); }
.potok-torrent-page :is(button, [role="button"], .stream-row, .file-card-row):focus-visible {
  outline: var(--kit-focus-ring);
  outline-offset: var(--kit-focus-offset);
}

/* Releases and placeholders share the same header and footer geometry. */
.potok-torrent-page .stream-row,
.potok-torrent-page .stream-skeleton-row {
  display: flex;
  flex-direction: column;
  gap: 0.75rem !important;
  padding: 1.25rem 1.5rem;
  border-radius: var(--radius-l);
  background: var(--glass-a04);
  border: 1px solid var(--glass-a06);
  margin-bottom: var(--space-s);
}
.potok-torrent-page .stream-row {
  position: relative;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(0,0,0,0.08);
  transition: background var(--timing-fast) ease, border-color var(--timing-fast) ease,
              transform var(--timing-fast) ease, box-shadow var(--timing-fast) ease;
  animation: potok-torrent-row-in 0.24s ease-out;
}
.potok-torrent-page .stream-row:hover {
  background: var(--glass-a06);
  border-color: rgba(255,255,255,0.16);
  transform: translateY(-2px);
  box-shadow: 0 12px 28px rgba(0,0,0,0.18);
}
.potok-torrent-page .stream-row-last-shell {
  --stream-row-last-fill: color-mix(in srgb, var(--accent) 8%, var(--glass-a04));
  --stream-row-last-stroke: color-mix(in srgb, var(--accent) 55%, var(--glass-a18));
  position: relative;
  margin-top: 0.9rem;
}
.potok-torrent-page .stream-row-last-shell:hover {
  --stream-row-last-fill: color-mix(in srgb, var(--accent) 12%, var(--glass-a06));
  --stream-row-last-stroke: var(--accent);
}
.potok-torrent-page .stream-row--active {
  border-color: color-mix(in srgb, var(--accent) 55%, var(--glass-a18));
  background: color-mix(in srgb, var(--accent) 8%, var(--glass-a04));
}
.potok-torrent-page .stream-row-last-shell .stream-row--last {
  transform: none;
  box-shadow: none;
  border-color: var(--stream-row-last-stroke);
  background: var(--stream-row-last-fill);
}
.potok-torrent-page .stream-row-last-caption {
  position: absolute;
  left: 1.15rem;
  top: 0;
  transform: translateY(-100%) translateY(1px);
  pointer-events: none;
  font: var(--font-caption-bold);
  font-size: 0.625rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent);
  padding: 0.22rem 0.6rem 0.18rem;
  line-height: 1;
  white-space: nowrap;
  background: var(--stream-row-last-fill);
  border: 1px solid var(--stream-row-last-stroke);
  border-bottom-color: var(--stream-row-last-fill);
  border-radius: 0.4rem 0.4rem 0 0;
}
.potok-torrent-page .stream-row-last-hint { font: var(--font-caption); font-size: 0.6875rem; color: var(--text-secondary); }
.potok-torrent-page :is(.stream-row-hit, .file-card-hit).ui-btn {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  padding: 0;
  background: transparent;
  color: transparent;
  overflow: hidden;
}
.potok-torrent-page :is(.stream-row-hit, .file-card-hit).ui-btn > span { position: absolute; clip-path: inset(50%); }
.potok-torrent-page .stream-row--busy,
.potok-torrent-page .stream-row--busy .stream-row-hit:disabled { cursor: progress; }
.potok-torrent-page .stream-row-busy-spinner {
  width: 1rem;
  height: 1rem;
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
}
.potok-torrent-page .spinner-outer {
  width: 100%;
  height: 100%;
  border: 2px solid var(--glass-a05);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: potok-torrent-spin 1s cubic-bezier(0.5, 0, 0.5, 1) infinite;
}
.potok-torrent-page .stream-header-row { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-m) !important; }
.potok-torrent-page :is(.stream-row-header-left, .stream-skeleton-header-left) { display: flex; flex-direction: column; gap: 0.5rem !important; flex: 1; }
.potok-torrent-page .stream-row-header-left { overflow: hidden; }
.potok-torrent-page .stream-title-text {
  font: var(--font-body-bold);
  font-weight: bold;
  color: var(--text-primary);
  line-height: 1.4;
  font-size: 0.9375rem;
  margin: 0;
  flex: 1;
}
.potok-torrent-page :is(.stream-size-badge, .stream-tag-badge) {
  background: var(--glass-a08);
  color: var(--text-primary);
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  font: var(--font-caption-bold);
  font-size: 0.6875rem;
}
.potok-torrent-page .stream-size-badge { border-radius: 0.375rem; white-space: nowrap; }
.potok-torrent-page .stream-badges-row { display: flex; gap: 0.5rem !important; flex-wrap: wrap; }
.potok-torrent-page .stream-tag-badge { text-transform: uppercase; }
.potok-torrent-page .stream-tag-badge.override-badge {
  background-color: var(--accent-dim);
  color: var(--accent);
  border: 1px solid var(--accent-semi);
  text-transform: none;
  display: inline-flex;
  align-items: center;
}
.potok-torrent-page .stream-footer-row { display: flex; justify-content: space-between; align-items: center; margin-top: 0.25rem; }
.potok-torrent-page :is(.stream-row-footer-separator, .stream-skeleton-footer-separator) {
  margin-top: 0.75rem;
  border-top: 1px solid var(--glass-a05);
  padding-top: 0.75rem;
}
.potok-torrent-page :is(.stream-footer-left, .stream-footer-right) {
  display: flex;
  align-items: center;
  gap: 1rem !important;
  font: var(--font-caption);
  color: var(--text-secondary);
}
.potok-torrent-page .stream-footer-right { gap: 1.25rem !important; }
.potok-torrent-page .tracker-name { font-weight: bold; color: var(--text-secondary); }
.potok-torrent-page .stream-peer-num { font-weight: bold; color: var(--text-primary); }
.potok-torrent-page .stream-stat-item { display: inline-flex; align-items: center; gap: 0.25rem !important; }
.potok-torrent-page .stat-icon { display: none; }
.potok-torrent-page .stream-play-action { display: flex; align-items: center; gap: 0.375rem !important; color: var(--accent); font-weight: 600; }
.potok-torrent-page .stream-play-icon { font-size: 0.5625rem; }
.potok-torrent-page .stream-empty-state {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  gap: var(--space-s) !important;
  padding: var(--space-xl) var(--space-m);
  margin-top: 0;
}
.potok-torrent-page .stream-empty-icon { color: inherit; }
.potok-torrent-page .stream-empty-state-text { font: var(--font-body); text-align: center; }
.potok-torrent-page .stream-skeleton-row { background: var(--glass-a03); border-color: var(--glass-a04); pointer-events: none; }
.potok-torrent-page .stream-skeleton-footer-separator { border-top-color: var(--glass-a03); }
.potok-torrent-page .streams-sidebar-poster.skeleton--tall {
  height: 22.5rem;
  border-radius: 0.75rem;
  background: var(--loading-skeleton-gradient);
  background-size: 200% 100%;
  animation: potok-torrent-shimmer var(--loading-skeleton-duration) linear infinite;
}
.potok-torrent-page .skeleton-pulse {
  background: var(--loading-skeleton-gradient);
  background-size: 200% 100%;
  animation: potok-torrent-shimmer var(--loading-skeleton-duration) linear infinite;
  border-radius: 0.25rem;
}
.potok-torrent-page .skeleton-title { height: 1rem; width: 75%; }
.potok-torrent-page .skeleton-badge-row { display: flex; gap: 0.5rem !important; margin-top: 0.25rem; }
.potok-torrent-page .skeleton-badge { height: 1.25rem; width: 3.75rem; }
.potok-torrent-page .skeleton-size { height: 1.25rem; width: 5rem; border-radius: 0.375rem; }
.potok-torrent-page .skeleton-footer-left { display: flex; align-items: center; gap: 1rem !important; }
.potok-torrent-page .skeleton-footer-right { display: flex; gap: 1.25rem !important; }
.potok-torrent-page .skeleton-text-small { height: 0.75rem; width: 6.25rem; }
.potok-torrent-page .skeleton-text-xs { height: 0.75rem; width: 3.75rem; }

/* Inspection and preparation. The SDK modal owns its backdrop and focus trap. */
.potok-torrent-page.torrent-loading-modal,
.potok-torrent-page.torrent-loading-modal-container {
  position: relative;
  align-self: center;
  width: min(32rem, calc(100vw - 2rem));
  height: auto;
  margin: 0;
  padding: 1.75rem;
  display: grid;
  gap: var(--space-l) !important;
  background: var(--bg-surface-high);
  border-radius: var(--radius-l);
  box-shadow: var(--shadow-l);
  animation: potok-torrent-modal-in 260ms cubic-bezier(0.16, 1, 0.3, 1);
}
.potok-torrent-page.torrent-loading-modal-container > .torrent-loading-modal { display: contents; }
.potok-torrent-page .torrent-loading-modal__body {
  min-width: 0;
  align-items: center;
  gap: var(--space-l) !important;
  padding-right: 1.75rem;
}
.potok-torrent-page .torrent-loading-modal__spinner {
  width: 3.5rem;
  height: 3.5rem;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--glass-a04);
}
.potok-torrent-page .torrent-loading-modal__spinner-track {
  width: 2.125rem;
  height: 2.125rem;
  border: 2px solid var(--accent-dim);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: potok-torrent-spin 900ms linear infinite;
}
.potok-torrent-page .torrent-loading-modal__copy { min-width: 0; gap: var(--space-xs) !important; }
.potok-torrent-page .torrent-loading-modal__title { margin: 0; font: var(--font-body-bold); font-size: 1rem; line-height: 1.35; }
.potok-torrent-page .torrent-loading-modal__release {
  max-width: 100%;
  overflow: hidden;
  color: var(--text-secondary);
  font: var(--font-body);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.potok-torrent-page .torrent-loading-modal__hint { max-width: 38ch; color: var(--text-tertiary); font: var(--font-caption); line-height: 1.5; }
.potok-torrent-page .torrent-loading-modal__close { position: absolute; top: var(--space-m); right: var(--space-m); width: 2rem; height: 2rem; }
.potok-torrent-page .torrent-loading-modal__cancel {
  justify-self: end;
  padding: 0.5rem 0.875rem;
  min-height: 2.5rem;
  border-radius: calc(var(--radius-m) + var(--kit-gap-tight) / 2);
  font: var(--kit-font-meta);
  font-weight: var(--font-weight-body-bold);
  line-height: var(--kit-leading-label);
  background: var(--kit-surface-raised);
}
.potok-torrent-page .torrent-loading-modal__cancel:hover { background: var(--kit-surface-overlay); }
@media (pointer: fine) {
  .potok-torrent-page .torrent-loading-modal__cancel { font-size: max(0.875rem, var(--font-size-metadata)); }
}
.potok-torrent-page .torrent-files-loading { min-height: 28rem; display: flex; flex-direction: column; }
.potok-torrent-page .torrent-files-loading__header {
  min-height: 4.5rem;
  padding: var(--space-m) var(--space-l);
  border-bottom: var(--glass-border);
  display: flex;
  align-items: center;
  gap: var(--space-m);
}
.potok-torrent-page .torrent-files-loading__heading { min-width: 0; display: flex; flex-direction: column; gap: 0.25rem; }
.potok-torrent-page .torrent-files-loading__heading h2 { margin: 0; overflow: hidden; font: var(--font-title2); text-overflow: ellipsis; white-space: nowrap; }
.potok-torrent-page .torrent-files-loading__heading span { color: var(--text-secondary); font: var(--font-caption); }
.potok-torrent-page .torrent-files-loading__rows { padding: var(--space-l); display: flex; flex-direction: column; gap: var(--space-s); }

/* Split workspace and the file rail also used by InlinePlayer. */
.potok-torrent-page .streams-page-shell--split {
  width: calc(100% - 2 * var(--streams-page-gutter));
  max-width: none;
  padding-block: var(--space-m);
}
.potok-torrent-page .streams-inline-workspace--split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(28rem, 21vw, 32rem);
  align-items: stretch;
  gap: var(--space-m) !important;
  height: 100%;
  min-height: 0;
}
.potok-torrent-page .streams-media-stage--preview {
  width: 100%;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  place-items: center;
}
.potok-torrent-page .streams-media-stage--preview > .streams-media-stage__surface {
  position: relative;
  width: auto;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-l);
}
.potok-torrent-page .streams-media-stage__release-title {
  position: absolute;
  bottom: var(--space-s);
  left: 50%;
  width: min(56rem, calc(100% - 2 * var(--space-xl)));
  overflow: hidden;
  display: -webkit-box;
  color: var(--text-tertiary);
  font: var(--font-caption);
  line-height: 1.35;
  text-align: center;
  text-shadow: 0 0.0625rem 0.25rem #000, 0 0 1rem #000;
  overflow-wrap: anywhere;
  pointer-events: none;
  transform: translateX(-50%);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.potok-torrent-page .streams-player-preview { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; background: #050506; }
.potok-torrent-page .streams-player-preview__artwork { position: absolute; inset: 0; filter: blur(1.25rem) brightness(0.34) saturate(0.8); opacity: 0.66; transform: scale(1.08); }
.potok-torrent-page .streams-player-preview__veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg,rgba(5,5,6,0.18),rgba(5,5,6,0.62)),radial-gradient(circle at center,transparent 0,rgba(5,5,6,0.32) 68%);
}
.potok-torrent-page .streams-player-preview__content {
  position: relative;
  width: min(28rem, calc(100% - 2 * var(--space-xl)));
  align-items: center;
  gap: var(--space-s) !important;
  color: var(--text-secondary);
  text-align: center;
}
.potok-torrent-page .streams-player-preview-icon { color: var(--accent); }
.potok-torrent-page .streams-player-preview-icon :is(svg, .sdk-btn-mask-icon) { width: 2rem !important; height: 2rem !important; }
.potok-torrent-page .streams-preview-title { color: var(--text-primary); font: var(--font-title2); margin: 0; }
.potok-torrent-page .streams-preview-hint { max-width: 42ch; font: var(--font-body); line-height: 1.5; }
.potok-torrent-page .streams-page-content:not(.streams-page-content--browser) { top: auto; padding: 0; }
.potok-torrent-page .torrent-files-panel .files-list-container { padding: 0; gap: 0; }
.potok-torrent-page .torrent-files-panel {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: var(--glass-border);
  border-radius: var(--radius-l);
  background: color-mix(in srgb, var(--bg-surface) 88%, transparent);
  -webkit-backdrop-filter: blur(1rem);
  backdrop-filter: blur(1rem);
  animation: potok-torrent-files-in 280ms cubic-bezier(0.16, 1, 0.3, 1) both;
}
.potok-torrent-page .torrent-files-panel :is(.episode-selector-content, .episode-popup-body, .episode-files-list) {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}
.potok-torrent-page .modal-header {
  flex: 0 0 auto;
  min-height: 4rem;
  padding: var(--space-s) var(--space-m);
  gap: var(--space-s) !important;
  border-bottom: var(--glass-border);
  align-items: center;
  justify-content: space-between;
}
.potok-torrent-page .modal-title-row { flex: 1; align-items: center; gap: 0.75rem !important; min-width: 0; }
.potok-torrent-page .modal-title-text-group { flex: 1; min-width: 0; gap: 0.1875rem !important; }
.potok-torrent-page .modal-title-primary-row { min-width: 0; align-items: center; gap: 0.5rem !important; }
.potok-torrent-page .modal-title { font: var(--font-title2); font-size: 0.9375rem; font-weight: 700; margin: 0; }
.potok-torrent-page .modal-subtitle { font: var(--font-caption); color: var(--text-secondary); }
.potok-torrent-page :is(.modal-title, .modal-subtitle, .parsing-hint-text, .file-card-title, .file-card-subtitle, .file-card-filename, .episode-card-title) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.potok-torrent-page .modal-header-actions-row { align-items: center; gap: 0.75rem !important; }
.potok-torrent-page .tv-progress-container {
  align-items: center;
  gap: var(--space-xs) !important;
  color: var(--accent);
  font: var(--font-caption-bold);
  font-size: 0.6875rem;
  margin-top: 0.125rem;
  opacity: 0.72;
}
.potok-torrent-page .episode-count-icon { color: inherit; }
.potok-torrent-page .episode-count-icon :is(svg, .sdk-btn-mask-icon) { width: 0.75rem !important; height: 0.75rem !important; }
.potok-torrent-page .episode-selector-more-btn :is(svg, .sdk-btn-mask-icon) { width: 1rem !important; height: 1rem !important; }
.potok-torrent-page :is(.modal-close-btn, .file-card-drag-handle) :is(svg, .sdk-btn-mask-icon) { width: 1.25rem !important; height: 1.25rem !important; }
.potok-torrent-page .popover-wrapper-relative { position: relative; }
.potok-torrent-page .popover-dropdown-menu {
  position: absolute;
  top: calc(100% + 0.375rem);
  right: 0;
  width: 13.75rem;
  background: rgba(20,20,25,0.95);
  backdrop-filter: blur(16px);
  border: 1px solid var(--glass-a08);
  border-radius: 0.625rem;
  box-shadow: 0 8px 32px var(--scrim-6);
  padding: 0.375rem;
}
.potok-torrent-page .popover-menu-item {
  justify-content: flex-start;
  gap: 0.625rem;
  width: 100%;
  padding: 0.5rem 0.625rem;
  border-radius: 0.375rem;
  color: white;
  font-size: 0.85rem;
  font-weight: 500;
  text-align: left;
}
.potok-torrent-page .popover-menu-item:hover { background: var(--glass-a06); }
.potok-torrent-page .modal-close-btn { width: 2.25rem; height: 2.25rem; color: var(--text-secondary); border-radius: var(--radius-s); }
.potok-torrent-page .modal-close-btn:hover { background: var(--bg-surface-high); color: var(--text-primary); }
.potok-torrent-page .edit-btn {
  gap: 0.375rem;
  background: var(--bg-surface-high);
  border: var(--glass-border);
  color: var(--text-primary);
  font: var(--font-caption-bold);
  padding: 0.375rem 0.875rem;
  border-radius: var(--radius-s);
}
.potok-torrent-page .edit-btn:hover { background: var(--bg-surface-highest); border-color: var(--text-tertiary); }
.potok-torrent-page .parsing-hint-strip {
  align-items: center;
  gap: 0.375rem;
  padding: var(--space-s) var(--space-l);
  border-bottom: var(--glass-border);
  color: var(--warning);
  font-size: 0.75rem;
  line-height: 1.3;
  overflow: hidden;
}
.potok-torrent-page .episode-popup-rows-scroll,
.potok-torrent-page .episode-picker-container {
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-color: var(--glass-a18) transparent;
  scrollbar-width: thin;
}
.potok-torrent-page .episode-popup-rows-scroll { padding: 0 0.375rem 0.75rem; gap: 0.75rem !important; }
.potok-torrent-page .episode-season-group { flex-shrink: 0; gap: 0; }
.potok-torrent-page .episode-season-group + .episode-season-group { margin-top: 1.5rem; }
.potok-torrent-page .season-section-header {
  align-items: center;
  gap: 0.625rem !important;
  min-height: 2.75rem;
  margin: 0;
  padding: var(--space-s) 0.625rem var(--space-xs);
  background: color-mix(in srgb, var(--bg-surface) 90%, transparent);
  border-bottom: 1px solid var(--border-subtle);
}
.potok-torrent-page .season-section-title { font-size: 1.25rem; font-weight: 900; color: rgba(255,255,255,0.9); }
.potok-torrent-page .season-section-count {
  margin-left: -0.125rem;
  margin-top: 0.375rem;
  font-size: 0.75rem;
  font-weight: 400;
  color: var(--text-tertiary);
}
.potok-torrent-page .file-card-row {
  position: relative;
  display: grid;
  align-items: center;
  grid-template-columns: 6rem minmax(0, 1fr) 2.25rem;
  grid-template-areas: "preview info drag" "preview details drag" "preview overrides drag";
  gap: 0.125rem var(--space-s) !important;
  min-height: 5.25rem;
  width: 100%;
  padding: 0.625rem;
  border: 1px solid transparent;
  border-radius: var(--radius-m);
  background: transparent;
  box-shadow: none;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--timing-fast) ease, border-color var(--timing-fast) ease;
}
.potok-torrent-page .file-card-row:hover { border-color: var(--glass-a08); background: var(--glass-a045); }
.potok-torrent-page .file-card-row.is-active {
  background: color-mix(in srgb, var(--accent) 12%, var(--glass-a025));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent);
}
.potok-torrent-page .file-card-row.is-active .file-card-title { color: color-mix(in srgb, var(--accent) 72%, white); }
.potok-torrent-page .file-card-row.is-dragging { opacity: 0.42; }
.potok-torrent-page .file-card-row.is-drop-target {
  border-color: color-mix(in srgb, var(--accent) 65%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, var(--glass-a025));
}
.potok-torrent-page .file-card-row--repair { min-height: 6.5rem; margin-block: 0.25rem; border-color: rgba(255,255,255,0.07); background: var(--glass-a025); }
.potok-torrent-page .file-card-banner {
  grid-area: preview;
  position: relative;
  width: 6rem;
  height: 3.375rem;
  border-radius: var(--radius-s);
  overflow: hidden;
  background-color: var(--bg-surface-high);
  border: 1px solid var(--glass-a08);
}
.potok-torrent-page :is(.file-card-image, .episode-card-image) { width: 100%; height: 100%; }
.potok-torrent-page .file-card-banner-overlay {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at top left, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.3) 35%, transparent 65%);
  pointer-events: none;
}
.potok-torrent-page .file-card-bg-number {
  position: absolute;
  top: 0.25rem;
  left: 0.375rem;
  font: 900 2rem/0.8 system-ui, -apple-system, sans-serif;
  color: rgba(255,255,255,0.28);
}
.potok-torrent-page .file-card-badge-checked { position: absolute; top: 0.5rem; right: 0.5rem; color: var(--accent); filter: drop-shadow(0 2px 4px var(--scrim-5)); }
.potok-torrent-page .file-card-info-panel { position: relative; grid-area: info; gap: 0.125rem !important; overflow: hidden; }
.potok-torrent-page .file-card-title { margin: 0; font: var(--font-body-bold); font-size: 0.9375rem; color: var(--text-primary); line-height: 1.3; }
.potok-torrent-page .file-card-subtitle { font: var(--font-caption); font-size: 0.75rem; color: var(--text-secondary); }
.potok-torrent-page .file-card-filename { margin-top: 0.125rem; font-size: 0.75rem; color: var(--text-tertiary); }
.potok-torrent-page .file-card-details-panel {
  grid-area: details;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-start;
  gap: 0.25rem;
  margin-right: 0;
}
.potok-torrent-page .file-card-watched-badge {
  background: var(--accent-dim);
  color: var(--accent);
  font-size: 0.6875rem;
  font-weight: 700;
  padding: 0.1875rem 0.625rem;
  border-radius: var(--radius-full);
  border: 1px solid hsla(var(--accent-h),var(--accent-s),var(--accent-l),0.35);
  box-shadow: 0 0 10px hsla(var(--accent-h),var(--accent-s),var(--accent-l),0.1);
  letter-spacing: 0.015em;
  text-shadow: 0 1px 2px var(--scrim-2);
}
.potok-torrent-page .file-card-size { font: bold 0.75rem monospace, Courier, sans-serif; color: var(--text-primary); }
.potok-torrent-page :is(.file-card-ext-badge, .file-card-override-badge) {
  font-size: 0.625rem;
  font-weight: 900;
  color: var(--text-secondary);
  background: var(--bg-surface-highest);
  padding: 0.125rem 0.5rem;
  border-radius: 0.375rem;
  border: var(--glass-border);
}
.potok-torrent-page .file-card-override-badge { font-weight: 800; padding-inline: 0.4375rem; white-space: nowrap; }
.potok-torrent-page .file-card-override-badge--anchor { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
/* The SDK paints either the bar or the subtitle in closed shadow roots.
   Only the bar reserves space, including when there are two title lines. */
.potok-torrent-page .file-card-info-panel > :is(.sdk-playback-progress--bar, .sdk-playback-progress--empty) {
  width: 100%;
  /* SDK label line, gap and track. */
  --torrent-progress-height: calc(0.75rem * 1.2 + 0.25rem + 0.1875rem);
  height: var(--torrent-progress-height);
  flex: none;
  color: var(--text-tertiary);
}
.potok-torrent-page .sdk-playback-progress--bar { margin-top: 0.125rem; }
.potok-torrent-page .sdk-playback-progress--empty {
  position: absolute;
  inset: auto 0 0;
  line-height: var(--torrent-progress-height);
}
.potok-torrent-page .sdk-playback-progress--watched {
  width: 1.25rem;
  height: 1.25rem;
  line-height: 0;
  color: var(--accent);
}
.potok-torrent-page .sdk-playback-progress--count {
  width: 10em;
  min-width: 4.5em;
  height: 1.5em;
  line-height: 1.5;
  color: var(--accent);
}
.potok-torrent-page .file-card-override-actions { grid-area: overrides; justify-self: start; align-items: center; gap: 0.25rem !important; }
.potok-torrent-page .file-card-drag-handle {
  position: relative;
  grid-area: drag;
  justify-self: center;
  align-items: center;
  flex-direction: column;
  width: 2.25rem;
  height: auto;
}
.potok-torrent-page .file-card-override-btn {
  width: 2rem;
  height: 2rem;
  border-radius: 0.5rem;
  color: var(--text-secondary);
  background: var(--bg-surface-highest);
  border: var(--glass-border);
}
.potok-torrent-page .file-card-override-btn:hover { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, var(--bg-surface-highest)); }
.potok-torrent-page .file-card-drag-handle.ui-icon-btn {
  height: 2.25rem;
  min-height: 0;
  border-radius: var(--radius-s);
  color: var(--text-tertiary);
  background: transparent;
}
.potok-torrent-page .file-card-drag-handle[data-reorder-handle="grip"]:enabled { cursor: grab; }
.potok-torrent-page .file-card-drag-handle[data-reorder-handle="grip"]:enabled:active { cursor: grabbing; }
.potok-torrent-page .file-card-drag-handle.ui-icon-btn:focus-visible { color: var(--text-primary); outline: 2px solid var(--accent); outline-offset: 2px; }
.potok-torrent-page .file-card-row--playlist .file-card-play-btn { display: none; }
.potok-torrent-page .episode-playlist-flat { gap: 0.25rem !important; width: 100%; }
.potok-torrent-page .file-card-row + .file-card-row { margin-top: 0.25rem; }
.potok-torrent-page .episode-playlist-flat .file-card-row { margin-top: 0; }
.potok-torrent-page .file-card-row--playlist:not(.file-card-row--repair) :is(.file-card-subtitle:not(.sdk-playback-progress--empty), .file-card-filename, .file-card-details-panel > *) {
  display: none;
}
.potok-torrent-page .episode-selector-content--files .modal-subtitle { display: none; }
.potok-torrent-page .episode-selector-more-btn {
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-s);
  color: var(--text-secondary);
  background: transparent;
}
.potok-torrent-page .episode-selector-more-btn:hover { border-color: var(--glass-a08); color: var(--text-primary); background: var(--glass-a05); }

/* Manual episode binding and saving. */
.potok-torrent-page .episode-picker-container { gap: var(--space-xl) !important; padding: var(--space-l); }
.potok-torrent-page .episode-picker-controls { flex-wrap: wrap; gap: var(--space-m) !important; }
.potok-torrent-page .episode-picker-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-m) !important;
  padding: var(--space-xl);
  min-height: 10rem;
  color: var(--text-secondary);
  font: var(--font-body);
  text-align: center;
}
.potok-torrent-page .picker-header-title { font: var(--font-title2); color: var(--text-primary); text-align: center; margin: var(--space-s) 0 0; overflow-wrap: anywhere; }
.potok-torrent-page .season-select-wrapper { position: relative; min-width: 0; }
.potok-torrent-page .season-select-trigger-btn {
  justify-content: flex-start;
  gap: 0.375rem;
  max-width: 100%;
  background: var(--glass-a05);
  border: 1px solid var(--glass-a08);
  padding: 0.5rem 0.875rem;
  border-radius: 1.25rem;
  color: var(--text-primary);
  font: 700 0.9rem var(--font-family);
  backdrop-filter: blur(10px);
  white-space: nowrap;
}
.potok-torrent-page .season-popover-menu {
  width: max-content;
  min-width: 11.25rem;
  max-width: min(20rem, 100%);
  max-height: min(17.5rem, 60dvh);
  overflow-y: auto;
  scrollbar-width: thin;
  background: rgba(20,20,25,0.92);
  backdrop-filter: blur(20px);
  border: 1px solid var(--glass-a1);
  border-radius: 0.75rem;
  box-shadow: 0 10px 30px var(--scrim-5);
  padding: 0.25rem;
  gap: 0.0625rem;
}
.potok-torrent-page .season-popover-item { width: 100%; justify-content: flex-start; font: var(--font-caption-bold); }
.potok-torrent-page .season-section { gap: var(--space-m) !important; }
.potok-torrent-page .episode-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(13.125rem, 1fr)); gap: var(--space-l) !important; }
.potok-torrent-page .episode-picker-card { position: relative; min-width: 0; gap: var(--space-s) !important; text-align: left; cursor: pointer; }
.potok-torrent-page .episode-card-preview-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 210 / 118;
  border-radius: var(--radius-m);
  overflow: hidden;
  background: var(--bg-surface-high);
  border: 1px solid var(--glass-a1);
  transition: var(--transition-interactive);
}
.potok-torrent-page .episode-picker-card:hover .episode-card-preview-wrap { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.potok-torrent-page .episode-card-badge {
  position: absolute;
  top: 0.375rem;
  right: var(--space-s);
  background: rgba(0,0,0,0.8);
  color: var(--text-primary);
  font: var(--font-caption-bold);
  font-size: 0.6875rem;
  padding: 0.1875rem 0.375rem;
  border-radius: calc(var(--radius-s) / 2);
}
.potok-torrent-page .episode-card-info { gap: var(--space-xs) !important; padding: 0 0.125rem; }
.potok-torrent-page .episode-card-title { font: var(--font-caption-bold); color: var(--text-primary); font-size: 0.8125rem; }
.potok-torrent-page .episode-picker-card:hover .episode-card-title { color: var(--accent); }
.potok-torrent-page .episode-card-date { font: var(--font-caption); color: var(--text-secondary); font-size: 0.6875rem; }
.potok-torrent-page .saving-overlay {
  position: absolute;
  inset: 0;
  background: rgba(13,14,18,0.6);
  backdrop-filter: var(--blur-glass);
  align-items: center;
  justify-content: center;
  animation: potok-torrent-fade var(--timing-base) ease-out;
}
.potok-torrent-page .saving-content {
  align-items: center;
  gap: var(--space-m) !important;
  background: var(--bg-surface-high);
  border: var(--glass-border);
  padding: var(--space-xl);
  border-radius: var(--radius-m);
  box-shadow: var(--shadow-l);
  min-width: 8.75rem;
  font: var(--font-body-bold);
}
.potok-torrent-page .premium-spinner { width: 3.75rem; height: 3.75rem; position: relative; align-items: center; justify-content: center; margin-bottom: 1rem; }
.potok-torrent-page .premium-spinner .spinner-outer { border-width: 3px; }
.potok-torrent-page .spinner-inner {
  position: absolute;
  width: 2.625rem;
  height: 2.625rem;
  border: 2px solid var(--glass-a03);
  border-bottom-color: var(--accent);
  border-radius: 50%;
  animation: potok-torrent-spin 1.4s linear infinite reverse;
}
.potok-torrent-page .media-not-found-container { height: 80vh; align-items: center; justify-content: center; gap: 1rem; }
.potok-torrent-page :is(.media-not-found-title, .media-not-found-icon) { color: var(--error); }

@media (min-width: 48rem) {
  .potok-torrent-page { --streams-page-gutter: 1.5rem; }
}
@media (min-width: 80rem) {
  .potok-torrent-page { --streams-page-gutter: 2rem; }
}
@media (max-width: 79.9375rem) {
  .potok-torrent-page .streams-browser-layout { grid-template-columns: minmax(0, 1fr); }
  .potok-torrent-page .streams-browser-layout .streams-page-sidebar { display: none; }
  .potok-torrent-page .streams-page-content--browser { padding-inline: 0; }
  .potok-torrent-page .streams-browser-layout .streams-header-back { display: inline-flex; flex: 0 0 auto; margin-right: var(--space-s); }
  .potok-torrent-page .streams-browser-layout .streams-results-header { justify-content: flex-start; }
  .potok-torrent-page .streams-header-actions { margin-left: auto; }
  .potok-torrent-page .streams-mobile-media-header {
    display: flex;
    align-items: center;
    gap: var(--space-m) !important;
    padding: var(--space-m) var(--space-m) 0;
    min-width: 0;
  }
  .potok-torrent-page .streams-mobile-media-header__poster { width: 3rem; aspect-ratio: 2 / 3; border-radius: 0.375rem; flex: 0 0 auto; }
  .potok-torrent-page .streams-mobile-media-header__info { min-width: 0; }
  .potok-torrent-page .streams-mobile-media-header__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .potok-torrent-page .streams-mobile-media-header__subtitle {
    margin: 0.125rem 0 0;
    font: var(--font-caption);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Only the inline player expands into the page. In the standalone selector
     the list scrolls independently of the panel controls at every width. */
  .potok-torrent-page:has(> .sdk-inline-player),
  .potok-torrent-page .sdk-inline-player,
  .potok-torrent-page .sdk-inline-player .streams-page-shell--split,
  .potok-torrent-page .sdk-inline-player .streams-inline-workspace--split,
  .potok-torrent-page .sdk-inline-player .streams-inline-workspace--split .streams-page-content,
  .potok-torrent-page .sdk-inline-player .torrent-files-panel { height: auto; overflow: visible; }
  .potok-torrent-page .streams-page-shell--split { padding-block: var(--space-m) var(--space-xxl); }
  .potok-torrent-page .streams-inline-workspace--split { display: flex; flex-direction: column; }
  .potok-torrent-page .streams-media-stage--preview { height: 0; }
  .potok-torrent-page .sdk-inline-player .torrent-files-panel { min-height: 28rem; }
  .potok-torrent-page .sdk-inline-player .torrent-files-panel :is(.episode-selector-content, .episode-popup-body, .episode-files-list, .episode-popup-rows-scroll) {
    flex: auto;
    overflow: visible;
  }
}
@media (max-width: 768px) {
  .potok-torrent-page { --torrent-inset: var(--space-m); }
  .potok-torrent-page:has(> .playback-workspace) { margin-bottom: calc(-1 * (var(--space-m) + var(--space-l))); }
  /* Both the page and its SDK wrapper reserve space for bottom navigation. */
  .potok-torrent-page:has(> .playback-workspace:not(.sdk-inline-player)) {
    --selector-bottom: calc(var(--mobile-bottom-nav-height) + var(--space-m));
    margin-bottom: calc(-1 * var(--selector-bottom));
    height: calc(100dvh - var(--selector-bottom) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  }
  .potok-torrent-page .playback-workspace { overflow-x: clip; }
  .potok-torrent-page .streams-browser-layout { display: block; }
  .potok-torrent-page .streams-browser-layout .streams-page-sidebar.skeleton-loading {
    display: block;
    position: absolute;
    inset: 0 auto auto 0;
    width: 100%;
    min-width: 0;
    height: 0;
    overflow: visible;
    background: transparent;
    border: 0;
    padding: 0;
    backdrop-filter: none;
    pointer-events: none;
  }
  .potok-torrent-page .streams-page-sidebar .streams-sidebar-back-btn { display: none; }
  .potok-torrent-page .streams-page-sidebar .skeleton--tall { display: block; }
  .potok-torrent-page .streams-page-content--browser { padding: 0; }
  .potok-torrent-page .streams-browser-layout .streams-results-header { padding-left: 0; min-height: 3rem; }
  .potok-torrent-page .streams-results-list { padding-bottom: var(--space-m); }
  .potok-torrent-page .stream-size-badge-fixed { flex-shrink: 0; align-self: flex-start; }
  .potok-torrent-page .stream-title-text {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-overflow: ellipsis;
    word-break: break-word;
  }
  .potok-torrent-page .stat-label { display: none; }
  .potok-torrent-page .stat-icon { display: inline; margin-right: 0.125rem; }
  .potok-torrent-page .stat-icon.green { color: #4cd964; }
  .potok-torrent-page .stat-icon.grey { color: #8e8e93; }
  .potok-torrent-page .stream-footer-row { font-size: 0.8rem; gap: 0.5rem !important; }
  .potok-torrent-page :is(.torrent-files-loading__header, .torrent-files-loading__rows) { padding: var(--space-m); }
  .potok-torrent-page .modal-header { min-height: 0; }
  .potok-torrent-page .modal-title-row { gap: 0.5rem !important; }
  .potok-torrent-page .torrent-files-panel :is(.modal-title-row, .modal-title-text-group) {
    flex: 1 1 auto !important;
    width: auto !important;
    min-width: 0;
    overflow: visible !important;
  }
  .potok-torrent-page .torrent-files-panel .modal-title-custom-size { display: block !important; }
  .potok-torrent-page .torrent-files-panel .tv-progress-container { display: flex !important; }
  .potok-torrent-page .modal-header-actions-row { gap: var(--space-xs) !important; flex: 0 0 auto; }
  .potok-torrent-page .file-card-row {
    grid-template-columns: min(8.75rem, 45%) minmax(0, 1fr);
    grid-template-rows: auto auto;
    gap: 0.5rem 0.75rem !important;
    padding: 0.625rem 0.75rem;
  }
  .potok-torrent-page .file-card-banner { grid-row: 1 / span 2; grid-column: 1; width: 100%; height: auto; aspect-ratio: 16 / 9; }
  .potok-torrent-page .file-card-bg-number { font-size: 2.2rem; top: 0.375rem; left: 0.5rem; }
  .potok-torrent-page .file-card-info-panel { grid-row: 1; grid-column: 2; gap: 0.25rem !important; }
  .potok-torrent-page .file-card-title {
    font-size: 0.93rem;
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .potok-torrent-page .file-card-subtitle { font-size: 0.78rem; }
  .potok-torrent-page .file-card-details-panel { grid-row: 2; grid-column: 2; gap: 0.375rem; }
  .potok-torrent-page .file-card-size { font-size: 0.65rem; white-space: nowrap; }
  .potok-torrent-page .file-card-ext-badge { font-size: 0.58rem; padding: 0.0625rem 0.25rem; }
  .potok-torrent-page :is(.file-card-watched-badge, .file-card-play-btn) { display: none; }
}
@media (max-width: 600px) {
  .potok-torrent-page .streams-header-actions .filter-btn-trigger,
  .potok-torrent-page .streams-header-actions .filter-btn-trigger-relative {
    padding: 0;
    width: 2.375rem;
    height: 2.375rem;
    flex: 0 0 2.375rem;
    justify-content: center;
    border-radius: 0.5rem;
  }
  .potok-torrent-page .streams-header-actions .ui-btn:is(.filter-btn-trigger, .filter-btn-trigger-relative) > span:last-child {
    position: absolute;
    clip-path: inset(50%);
  }
  .potok-torrent-page .filter-popover-wrapper > .ui-btn::after { display: none; }
}
@media (pointer: coarse) {
  .potok-torrent-page :is(.torrent-loading-modal__close, .torrent-loading-modal__cancel),
  .potok-torrent-page :is(.streams-header-back, .filter-btn-trigger, .filter-btn-trigger-relative, .modal-close-btn, .episode-selector-more-btn, .stream-empty-retry) {
    min-width: 44px;
    min-height: 44px;
  }
}
@media (max-width: 30rem) {
  .potok-torrent-page.torrent-loading-modal,
  .potok-torrent-page.torrent-loading-modal-container { padding: var(--space-xl); }
  .potok-torrent-page .torrent-loading-modal__body { flex-direction: column; padding: var(--space-s) 0 0; text-align: center; }
  .potok-torrent-page .torrent-loading-modal__copy { align-items: center; }
  .potok-torrent-page .torrent-loading-modal__cancel { width: 100%; }
}

@keyframes potok-torrent-shimmer {
  from { background-position: 100% 0; }
  to { background-position: 0 0; }
}
@keyframes potok-torrent-row-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes potok-torrent-files-in {
  from { opacity: 0; transform: translateY(0.75rem); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes potok-torrent-modal-in {
  from { opacity: 0.72; filter: blur(3px); transform: scale(0.985); }
  to { opacity: 1; filter: blur(0); transform: scale(1); }
}
@keyframes potok-torrent-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes potok-torrent-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .potok-torrent-page .skeleton-pulse,
  .potok-torrent-page .streams-sidebar-poster.skeleton--tall { animation: none; background: var(--loading-skeleton-base); }
  .potok-torrent-page.torrent-loading-modal,
  .potok-torrent-page.torrent-loading-modal-container,
  .potok-torrent-page :is(.stream-row, .spinner-outer, .spinner-inner, .torrent-files-panel, .torrent-loading-modal__spinner-track, .saving-overlay, .filter-popover) {
    animation: none;
    transition: none;
  }
}
`;
