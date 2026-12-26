// The SDK adds the plugin scope. Keep this layer local to the torrent page as
// the same plugin also contributes controls to the host's settings and details.
// VStack/HStack with spacing: 0 emit an inline gap, hence the gap overrides.
export const torrentPageCss = `
.potok-torrent-page {
  --streams-page-max-width: var(--wide-shell-max-width, 100rem);
  --streams-page-gutter: var(--space-m);
  --torrent-line: color-mix(in srgb, var(--text-primary) 10%, transparent);
  --torrent-muted: color-mix(in srgb, var(--text-primary) 7%, transparent);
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
.potok-torrent-page .streams-poster-image { height: 100%; width: 100%; }
.potok-torrent-page .streams-page-backdrop {
  position: absolute;
  inset: 0 -4rem;
  filter: blur(5rem) saturate(.8);
  opacity: .13;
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
  overflow-y: auto;
  scrollbar-width: thin;
  border-right: 1px solid var(--torrent-line);
}
.potok-torrent-page .streams-sidebar-poster {
  width: min(100%, 33dvh);
  flex: none;
  aspect-ratio: 2 / 3;
  margin-bottom: 1.25rem;
  overflow: hidden;
  border: 1px solid var(--glass-a12);
  border-radius: var(--radius-l);
  background: var(--bg-surface-high);
}
.potok-torrent-page .streams-poster-placeholder {
  height: 100%;
  width: 100%;
  padding: var(--space-l);
  flex-direction: column !important;
  align-items: center;
  justify-content: center;
  gap: var(--space-s) !important;
  text-align: center;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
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
  background: var(--torrent-muted);
  color: var(--text-primary);
}
.potok-torrent-page .rating-badge .streams-star { color: var(--warning); }
.potok-torrent-page .streams-star svg { fill: currentColor; }
.potok-torrent-page .media-glass-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem 0.375rem;
  background: var(--kit-surface-glass);
  backdrop-filter: var(--blur-glass);
  border: 0.5px solid var(--glass-a15);
  color: var(--text-primary);
  border-radius: 0.375rem;
  font: var(--font-caption-bold);
  font-size: 0.65625rem;
}
.potok-torrent-page .streams-sidebar-overview {
  flex: none;
  margin: 0.875rem 0 0;
  padding-right: 0.5rem;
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
  padding: .25rem .25rem 1rem;
  margin: 0 -.25rem;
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
  flex: none;
  gap: var(--space-s) !important;
  position: relative;
  padding-block: .375rem;
}
.potok-torrent-page .streams-results-count { font-weight: 700; color: var(--text-primary); font-size: 1.25rem; letter-spacing: -.02em; }
.potok-torrent-page .streams-header-actions { display: flex; align-items: center; gap: var(--space-s) !important; }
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
.potok-torrent-page :is(.streams-sidebar-back-btn, .streams-header-back, .torrent-loading-modal__close) {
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
  border-radius: var(--radius-full);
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
}
.potok-torrent-page .torrent-choices {
  position: static;
  width: 100%;
  background: var(--bg-surface);
  border: 1px solid var(--torrent-line);
  border-radius: var(--radius-m);
  padding: .75rem;
  display: flex;
  flex: none;
  min-width: 0;
  gap: .625rem !important;
  max-height: min(17.5rem, 36dvh);
  overflow-y: auto;
  scrollbar-width: thin;
  animation: potok-torrent-fade var(--timing-fast) ease-out;
}
.potok-torrent-page .filter-choice-group,
.potok-torrent-page .filter-popover-menu-sort {
  flex: none;
  align-items: center;
  gap: .375rem !important;
  flex-wrap: wrap !important;
}
.potok-torrent-page .filter-section-title {
  font-size: .8125rem;
  font-weight: 600;
  color: var(--text-secondary);
  min-width: 6rem;
  padding: 0 0.5rem;
}
.potok-torrent-page .filter-popover-item {
  display: flex;
  max-width: 100%;
  align-items: center;
  padding: .5rem .75rem;
  min-height: 2.25rem;
  border-radius: var(--radius-full);
  background: var(--torrent-muted);
  cursor: pointer;
  font: var(--font-body-bold);
  font-size: 0.8125rem;
  color: var(--text-secondary);
  transition: var(--transition-interactive);
  white-space: normal;
  overflow-wrap: anywhere;
  gap: .375rem;
}
.potok-torrent-page .filter-popover-item:hover { background: var(--bg-surface-highest); color: var(--text-primary); }
.potok-torrent-page .filter-popover-item.active { color: var(--accent); background: var(--accent-dim); }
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
.potok-torrent-page :is(button, [role="button"], .stream-row):focus-visible {
  outline: var(--kit-focus-ring);
  outline-offset: var(--kit-focus-offset);
}

/* Releases and placeholders share the same header and footer geometry. */
.potok-torrent-page .stream-row,
.potok-torrent-page .stream-skeleton-row {
  display: flex;
  flex-direction: column;
  gap: 0.75rem !important;
  flex: none;
  padding: 1rem 1.25rem;
  border-radius: var(--radius-m);
  background: var(--bg-surface);
  border: 1px solid var(--torrent-line);
}
.potok-torrent-page .stream-row {
  position: relative;
  cursor: pointer;
  transition: background var(--timing-fast) ease, border-color var(--timing-fast) ease;
}
@media (hover: hover) {
  .potok-torrent-page .stream-row:hover {
    background: var(--bg-surface-high);
    border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  }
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
.potok-torrent-page .stream-row-hit.ui-btn {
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
.potok-torrent-page .stream-row-hit.ui-btn > span { position: absolute; clip-path: inset(50%); }
.potok-torrent-page .stream-row:has(.stream-binding-action) .stream-footer-row { padding-inline-end: 2.75rem; }
.potok-torrent-page .stream-binding-action {
  position: absolute;
  right: .75rem;
  bottom: .375rem;
  width: 2.25rem;
  height: 2.25rem;
  color: var(--text-secondary);
}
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
.potok-torrent-page .stream-row-header-left { min-width: 0; overflow: hidden; }
.potok-torrent-page .stream-title-text {
  font: var(--font-body-bold);
  font-weight: 600;
  overflow-wrap: anywhere;
  color: var(--text-primary);
  line-height: 1.4;
  font-size: 0.9375rem;
  margin: 0;
  flex: 1;
}
.potok-torrent-page :is(.stream-size-badge, .stream-tag-badge) {
  background: var(--torrent-muted);
  color: var(--text-primary);
  padding: 0.25rem 0.5rem;
  border-radius: .375rem;
  font: var(--font-caption-bold);
  font-size: 0.6875rem;
}
.potok-torrent-page .stream-size-badge {
  white-space: nowrap;
  background: transparent;
  color: var(--accent);
  padding: 0;
  line-height: 1.5;
  font-size: .875rem;
  font-variant-numeric: tabular-nums;
}
.potok-torrent-page .stream-badges-row {
  display: flex;
  align-items: center;
  gap: .375rem !important;
  flex-wrap: wrap !important;
}
.potok-torrent-page .stream-tag-badge { font-size: .75rem; overflow-wrap: anywhere; max-width: 100%; }
.potok-torrent-page .stream-voices {
  color: var(--text-secondary);
  font-size: .8125rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
  min-width: 0;
}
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
  margin-top: 0;
  border-top: 1px solid var(--torrent-line);
  padding-top: .625rem;
}
.potok-torrent-page :is(.stream-footer-left, .stream-footer-right) {
  display: flex;
  align-items: center;
  gap: 1rem !important;
  font: var(--font-caption);
  color: var(--text-secondary);
}
.potok-torrent-page .stream-footer-right { gap: .875rem !important; flex: none; font-variant-numeric: tabular-nums; }
.potok-torrent-page .stream-footer-left { min-width: 0; flex-wrap: wrap; gap: .375rem !important; }
.potok-torrent-page .tracker-name { font-weight: 600; color: var(--text-secondary); overflow-wrap: anywhere; }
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
.potok-torrent-page .media-not-found-container { height: 80vh; align-items: center; justify-content: center; gap: 1rem; }
.potok-torrent-page :is(.media-not-found-title, .media-not-found-icon) { color: var(--error); }

@media (min-width: 48rem) {
  .potok-torrent-page { --streams-page-gutter: 1.5rem; }
}
@media (min-width: 80rem) {
  .potok-torrent-page { --streams-page-gutter: 2rem; }
}
@media (max-width: 79.9375rem) {
  .potok-torrent-page .streams-browser-layout { display: flex; flex-direction: column; }
  .potok-torrent-page .streams-browser-layout .streams-page-sidebar { display: none; }
  .potok-torrent-page .streams-page-content--browser { padding-inline: 0; flex: 1; height: auto; }
  .potok-torrent-page .streams-browser-layout .streams-header-back { display: inline-flex; flex: 0 0 auto; margin-right: var(--space-s); }
  .potok-torrent-page .streams-browser-layout .streams-results-header { justify-content: flex-start; }
  .potok-torrent-page .streams-header-actions { margin-left: auto; }
  .potok-torrent-page .streams-mobile-media-header {
    display: flex;
    align-items: center;
    gap: var(--space-m) !important;
    padding: var(--space-m) 0;
    flex: none;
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
}
@media (max-width: 768px) {
  .potok-torrent-page { --torrent-inset: var(--space-m); }
  .potok-torrent-page:has(> .streams-page-layout--browser) {
    height: calc(100dvh - var(--topbar-height) - var(--mobile-bottom-nav-height, 4rem) - env(safe-area-inset-bottom, 0px));
  }
  .potok-torrent-page .stream-row,
  .potok-torrent-page .stream-skeleton-row { padding: .875rem; gap: .625rem !important; }
  .potok-torrent-page .streams-results-count { font-size: .9375rem; }
  .potok-torrent-page .filter-section-title { flex-basis: 100%; padding: 0; }
  .potok-torrent-page .stream-voices { flex-basis: 100%; }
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
  .potok-torrent-page .stat-icon.green { color: var(--success); }
  .potok-torrent-page .stat-icon.grey { color: var(--text-secondary); }
  .potok-torrent-page .stream-footer-row { font-size: 0.8rem; gap: 0.5rem !important; }
}
@media (max-width: 600px) {
  .potok-torrent-page .streams-header-actions .filter-btn-trigger,
  .potok-torrent-page .streams-header-actions .filter-btn-trigger-relative {
    padding: 0;
    width: 2.375rem;
    height: 2.375rem;
    flex: 0 0 2.375rem;
    justify-content: center;
    border-radius: var(--radius-full);
  }
  .potok-torrent-page .streams-header-actions .ui-btn:is(.filter-btn-trigger, .filter-btn-trigger-relative) > span:last-child {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .potok-torrent-page .filter-popover-wrapper > .ui-btn::after { display: none; }
}
@media (pointer: coarse) {
  .potok-torrent-page :is(.torrent-loading-modal__close, .torrent-loading-modal__cancel),
  .potok-torrent-page :is(.streams-header-back, .filter-btn-trigger, .filter-btn-trigger-relative, .stream-empty-retry) {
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
  .potok-torrent-page :is(.stream-row, .spinner-outer, .torrent-loading-modal__spinner-track, .torrent-choices) {
    animation: none;
    transition: none;
  }
}
`;
