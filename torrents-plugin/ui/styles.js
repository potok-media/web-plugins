// The host scopes this sheet to the plugin. Only the release browser scrolls;
// native playback and the episode panel keep their own layout.
export const torrentPageCss = `
.potok-torrent-page {
  --line: color-mix(in srgb, var(--text-primary) 12%, transparent);
  --muted: color-mix(in srgb, var(--text-secondary) 82%, var(--text-primary));
  --panel: color-mix(in srgb, var(--bg-surface) 70%, transparent);
  --inset: var(--space-xl);
  --actions: 88px;
  --columns: 12% minmax(0,1fr) 18% 11% 10% 9% var(--actions);
  background: transparent;
  color: var(--text-primary);
  position: relative;
  display: block;
  margin: calc(-1 * var(--inset));
  height: calc(100dvh - var(--topbar-height));
  min-width: 0;
  min-height: 0;
  align-self: stretch;
  flex: none;
  overflow: hidden;
}
.potok-torrent-page :where(.potok-hstack,.potok-vstack,.potok-text) { min-width: 0; overflow-wrap: anywhere; }
.potok-torrent-page :where(.potok-text) { font: inherit; color: inherit; }
.potok-torrent-page .streams-page-layout--browser {
  height: 100%;
  min-height: 0;
  background: transparent;
  display: block;
  overflow: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line) transparent;
  scroll-padding: 1rem;
}
.potok-torrent-page .source-hero {
  position: relative;
  justify-content: center;
  align-items: flex-start;
  padding: 1rem var(--page-gutter) 1.5rem;
  min-height: clamp(10rem,16vw,18rem);
  overflow: hidden;
  gap: .625rem !important;
}
.potok-torrent-page .streams-page-backdrop {
  filter: none;
  position: absolute;
  inset: 0 0 0 auto;
  width: 76%;
  height: 100%;
  object-fit: cover;
  object-position: center 38%;
  pointer-events: none;
  opacity: .8;
  mask-image: linear-gradient(90deg,transparent 0%,#0003 32%,black 78%),linear-gradient(black 55%,transparent);
  mask-composite: intersect;
}
.potok-torrent-page .streams-page-backdrop img { width: 100%; height: 100%; object-fit: cover; object-position: center 38%; }
.potok-torrent-page :is(.source-title,.source-caption,.source-back) { position: relative; }
.potok-torrent-page .source-back { background:var(--panel); border-radius:50%; }
.potok-torrent-page .source-title {
  margin: 0;
  max-width: min(65%,24ch);
  font-size: clamp(2rem,3.3vw,3.75rem);
  line-height: 1.08;
  letter-spacing: -.035em;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.potok-torrent-page .source-caption { flex-wrap: wrap; gap: .75rem !important; color: var(--muted); max-width: 70%; }
.potok-torrent-page .streams-results-track {
  margin: 0 var(--page-gutter);
  padding-bottom: calc(2rem + env(safe-area-inset-bottom,0px));
  gap: .25rem !important;
  font-variant-numeric: tabular-nums;
}
.potok-torrent-page .source-search {
  display: grid;
  grid-template-columns: minmax(0,1fr) max-content;
  align-items: center;
  max-width: 42rem;
  width: 100%;
}
.potok-torrent-page .source-query { width: 100%; min-width: 0; margin: 0; }
.potok-torrent-page .source-search .filter-btn-trigger.ui-btn {
  width: auto;
  min-width: 44px;
  min-height: 44px;
  padding-inline: .875rem;
  white-space: nowrap;
}
.potok-torrent-page .streams-results-header,
.potok-torrent-page .streams-header-actions,
.potok-torrent-page .quality-tabs,
.potok-torrent-page .source-active {
  align-items: center;
  flex-wrap: wrap;
  gap: .5rem !important;
}
.potok-torrent-page .streams-results-header { padding: .625rem 0; margin:0; justify-content:flex-start; gap: .625rem 1.5rem !important; }
.potok-torrent-page .streams-results-count { font-size: clamp(1.25rem,1.8vw,1.8rem); font-weight: 700; letter-spacing: -.025em; }
.potok-torrent-page .streams-header-actions { margin-inline-start: auto; }
.potok-torrent-page :is(.torrent-sort,.torrent-filters) { width:auto; margin:0; }
.potok-torrent-page .filter-btn-trigger-relative.ui-btn { width:auto; height:auto; border-radius:var(--radius-full); }
.potok-torrent-page :is(.ui-btn,.ui-select,.source-back,.source-refresh,.source-details,.stream-binding-action) {
  min-height: 44px;
  min-width: 44px;
  max-width: 100%;
}
.potok-torrent-page .quality-tab.ui-btn {
  border: none;
  background: transparent;
  padding-inline: .5rem;
  border-radius: 0;
  color: var(--muted);
}
.potok-torrent-page .quality-tab.active { color: var(--accent); box-shadow: inset 0 -2px currentColor; }
.potok-torrent-page :is(.filter-btn-trigger,.stream-empty-retry) { background: var(--panel); align-self: center; border-radius: var(--radius-full); }
.potok-torrent-page .source-clear { color: var(--accent); }
.potok-torrent-page .source-picks { margin-bottom:.5rem; }
.potok-torrent-page .quick-toggle.ui-btn {
  justify-content:flex-start;
  align-self:flex-start;
  padding:.375rem 0;
  height:auto;
  white-space:normal;
  text-align:start;
  font-size:.875rem;
  color:var(--muted);
}
.potok-torrent-page .quick-list { gap: .75rem !important; }
.potok-torrent-page .choice-best { --tint: #69dbad; }
.potok-torrent-page .choice-light { --tint: #84beff; }
.potok-torrent-page .choice-ultra { --tint: #c493ff; }
.potok-torrent-page .quick-choice {
  position: relative;
  flex: 1;
  border-radius: var(--radius-l);
  background: color-mix(in srgb,var(--tint) 11%,var(--panel));
  border: 1px solid color-mix(in srgb,var(--tint) 26%,transparent);
  padding: 1rem 1.125rem;
  gap: .25rem !important;
}
.potok-torrent-page .quick-choice.choice-best {
  flex: 1.12;
  background: color-mix(in srgb,var(--tint) 19%,var(--panel));
  border-color: color-mix(in srgb,var(--tint) 48%,transparent);
}
.potok-torrent-page .choice-mark { color: color-mix(in srgb,var(--tint) 68%,var(--text-primary)); font-weight: 650; font-size: .875rem; }
.potok-torrent-page .quick-format { margin-top: .375rem; font-size: 1.25rem; font-weight: 700; letter-spacing: -.02em; }
.potok-torrent-page :is(.source-format,.source-meta,.quick-meta,.stream-row-last-hint,.source-columns) {
  font-size: .84375rem;
  line-height: 1.45;
  color: var(--muted);
}
.potok-torrent-page .source-columns,
.potok-torrent-page .stream-row {
  display: grid;
  grid-template-columns: var(--columns);
  align-items: center;
  padding-inline: 1rem;
  gap: 0 !important;
}
.potok-torrent-page .source-columns { padding-block: .75rem; border-block: 1px solid var(--line); }
.potok-torrent-page .stream-row {
  position: relative;
  border-radius: var(--radius-m);
  margin:0;
  border:0;
  box-shadow:none;
  animation:none;
  transform:none;
  min-height: 5rem;
  padding-block: .875rem;
  background: color-mix(in srgb,var(--tint,transparent) 9%,transparent);
  font-size: .9375rem;
  line-height: 1.4;
  transition: background-color 150ms ease;
}
.potok-torrent-page :is(.source-quality,.source-name) { gap: .2rem !important; }
.potok-torrent-page :is(.source-quality,.source-name,.stream-voices) { padding-inline-end: .75rem; }
.potok-torrent-page .stream-row-title { margin: 0; font-size: 1rem; line-height: 1.35; letter-spacing: -.015em; overflow-wrap: anywhere; }
.potok-torrent-page .stream-tag-badge { font-size: 1rem; font-weight: 700; text-transform:none; padding:0; background:none; }
.potok-torrent-page .tracker-name { color:var(--muted); font-size:.875rem; }
.potok-torrent-page :is(.source-size,.source-seeds,.column-size,.column-sharing) { text-align: end; }
.potok-torrent-page :is(.source-seeds,.column-sharing) { padding-inline-end: .5rem; }
.potok-torrent-page :is(.source-last,.source-seeds) { color: color-mix(in srgb,var(--accent) 75%,var(--text-primary)); font-weight: 600; }
.potok-torrent-page .source-last { font-size: .8125rem; }
.potok-torrent-page .source-original { grid-column: 1/-1; margin-top: .75rem; padding-top:.75rem; border-top: 1px solid var(--line); color:var(--muted); }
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
.potok-torrent-page :is(.source-details,.stream-binding-action) {
  position: relative;
  grid-column: -2 / -1;
  grid-row: 1;
  justify-self: end;
  align-self: center;
  width: 44px;
  height: 44px;
  color: var(--muted);
}
.potok-torrent-page .stream-row:has(.stream-binding-action) .source-details { justify-self: start; }
@media (min-width: 46.001rem) {
  .potok-torrent-page .stream-row { grid-template-rows: minmax(3.25rem,auto); }
}
.potok-torrent-page :focus-visible { box-shadow: var(--kit-focus-ring); }
@media (hover: hover) {
  .potok-torrent-page .stream-row:hover { background: color-mix(in srgb,var(--tint,var(--text-primary)) 15%,transparent); }
  .potok-torrent-page .quick-choice:hover { filter: brightness(1.12); }
}
.potok-torrent-page .stream-empty-state { align-items:center; gap:1rem !important; padding:2rem 1rem; text-align:center; }
.potok-torrent-page .stream-skeleton-row { align-items:center; padding:1.25rem 1rem; gap:1rem !important; }
.potok-torrent-page .skeleton-copy { flex:1; gap:.625rem !important; }
.potok-torrent-page .skeleton-pulse {
  background: var(--loading-skeleton-gradient);
  background-size: 200% 100%;
  animation: potok-torrent-shimmer var(--loading-skeleton-duration) linear infinite;
  border-radius: .25rem;
}
.potok-torrent-page .skeleton-title { height: 1rem; width: 75%; }
.potok-torrent-page .skeleton-badge { height: 1.25rem; width: 3.75rem; }
.potok-torrent-page .skeleton-size { height: 1.25rem; width: 5rem; }
.potok-torrent-page .skeleton-text-small { height: 0.75rem; width: 6.25rem; }
.potok-torrent-page .skeleton-text-xs { height: 0.75rem; width: 3.75rem; }
@media (max-width: 66rem) {
  .potok-torrent-page { --columns: 14% minmax(0,1fr) 17% 12% 11% var(--actions); }
  .potok-torrent-page :is(.column-tracker,.tracker-name) { display:none; }
  .potok-torrent-page .streams-header-actions { margin-inline-start:0; }
}
@media (max-width: 768px) {
  .potok-torrent-page { --inset: var(--space-m); height: calc(100dvh - var(--topbar-height) - var(--mobile-bottom-nav-height,4rem) - env(safe-area-inset-bottom,0px)); }
}
@media (max-width: 46rem) {
  .potok-torrent-page .source-search .sdk-btn-mask-icon { display:none; }
  .potok-torrent-page .source-hero { padding-block:.625rem 1rem; min-height:8rem; }
  .potok-torrent-page .source-title { font-size:1.75rem; max-width:100%; }
  .potok-torrent-page .streams-page-backdrop { opacity:.36; width:100%; }
  .potok-torrent-page .source-caption { max-width:100%; gap:.5rem !important; font-size:.875rem; }
  .potok-torrent-page .streams-results-header { gap:.25rem !important; }
  .potok-torrent-page .quality-tabs { width:100%; justify-content:space-between; gap:0 !important; }
  .potok-torrent-page .quality-tab.ui-btn { padding-inline:.25rem; font-size:.875rem; }
  .potok-torrent-page .streams-header-actions { width:100%; gap:.375rem !important; }
  .potok-torrent-page :is(.torrent-sort,.torrent-filters) { flex:1 1 6rem; min-width:0; }
  .potok-torrent-page .torrent-sort { flex-grow:1.5; }
  .potok-torrent-page :is(.ui-select,.filter-btn-trigger-relative.ui-btn) { width:100%; min-width:0; padding-inline:.5rem; }
  .potok-torrent-page .streams-header-actions .sdk-btn-mask-icon { display:none; }
  .potok-torrent-page .source-refresh .sdk-btn-mask-icon { display:inline-block; }
  .potok-torrent-page .safe-select-trigger-content { min-width:0; overflow:hidden; }
  .potok-torrent-page .safe-select-trigger-content > span:last-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .potok-torrent-page .quick-list { flex-direction:column; gap:.5rem !important; }
  .potok-torrent-page .quick-choice { display:grid; grid-template-columns:1fr auto; align-items:center; padding:.75rem; }
  .potok-torrent-page .quick-format { margin:0; font-size:.9375rem; }
  .potok-torrent-page .quick-meta { grid-column:1/-1; }
  .potok-torrent-page .source-columns { display:none; }
  .potok-torrent-page .stream-row {
    grid-template-columns: minmax(0,1fr) auto auto;
    grid-template-areas: "name name name" "quality voice voice" "tracker size seeds";
    gap:.5rem !important;
    padding:.875rem .625rem;
    font-size:.875rem;
  }
  .potok-torrent-page .source-name { grid-area:name; padding-inline-end:44px; min-height:44px; }
  .potok-torrent-page .stream-row:has(.stream-binding-action) .source-name { padding-inline-end:88px; }
  .potok-torrent-page :is(.source-details,.stream-binding-action) { position:absolute; grid-area:auto; top:.375rem; inset-inline-end:0; }
  .potok-torrent-page .stream-row:has(.stream-binding-action) .source-details { inset-inline-end:44px; }
  .potok-torrent-page .source-quality { grid-area:quality; flex-direction:row; flex-wrap:wrap; align-items:center; gap:.375rem !important; padding:0; }
  .potok-torrent-page .stream-tag-badge { font-size:.875rem; }
  .potok-torrent-page .stream-voices { grid-area:voice; text-align:end; padding:0; max-width:42vw; justify-self:end; }
  .potok-torrent-page .tracker-name { grid-area:tracker; display:block; }
  .potok-torrent-page .source-size { grid-area:size; }
  .potok-torrent-page .source-seeds { grid-area:seeds; padding:0; }
  .potok-torrent-page .source-original { grid-row:4; margin-top:0; }
}
@media (max-width: 24rem) {
  .potok-torrent-page .streams-header-actions { display:grid; grid-template-columns:1fr 44px 44px; }
  .potok-torrent-page .streams-header-actions:has(.filter-btn-trigger) { grid-template-columns:1fr 44px; }
  .potok-torrent-page .streams-header-actions .filter-btn-trigger { grid-column:1/-1; }
  .potok-torrent-page .torrent-filters .sdk-btn-mask-icon { display:inline-block; }
  .potok-torrent-page .torrent-filters .filter-btn-text { position:absolute; clip-path:inset(50%); }
  .potok-torrent-page .torrent-filters .filter-btn-trigger-relative > svg { display:none; }
}

.potok-torrent-page.torrent-binding-modal,
.potok-torrent-page.torrent-loading-modal-container {
  box-sizing:border-box;
  position:relative;
  align-self:center;
  width:min(32rem,calc(100vw - 2rem));
  height:auto;
  max-height:calc(100dvh - 2rem);
  overflow:auto;
  margin:0;
  padding:clamp(1rem,4vw,1.75rem);
  border-radius:var(--radius-l);
  background:var(--bg-surface-high);
  box-shadow:var(--shadow-l);
}
.potok-torrent-page .binding-body { gap:1rem !important; }
.potok-torrent-page :is(.binding-choices,.binding-footer,.torrent-loading-modal__copy) { gap:.5rem !important; }
.potok-torrent-page .binding-body .ui-btn { width:100%; height:auto; white-space:normal; padding:.625rem .875rem; }
.potok-torrent-page .binding-choice.ui-btn { flex-direction:row-reverse; justify-content:space-between; text-align:start; }
.potok-torrent-page .binding-select .safe-select-trigger-content > span:last-child,
.potok-torrent-page .binding-filename { min-width:0; white-space:normal; overflow-wrap:anywhere; text-align:start; }
.potok-torrent-page .binding-footer { border-top:1px solid var(--line); padding-top:.5rem; }
.potok-torrent-page .binding-footer .binding-action { flex:1; }
.potok-torrent-page .torrent-loading-modal { gap:1rem !important; }
.potok-torrent-page .torrent-loading-modal__body { align-items:center; gap:1rem !important; padding-inline-end:2rem; }
.potok-torrent-page .torrent-loading-modal__spinner-track {
  width:2rem; height:2rem; border:2px solid var(--accent-dim); border-top-color:var(--accent);
  border-radius:50%; animation:potok-torrent-spin 900ms linear infinite;
}
.potok-torrent-page .torrent-loading-modal__title { font-size:1rem; margin:0; }
.potok-torrent-page .torrent-loading-modal__release { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.potok-torrent-page .torrent-loading-modal__hint { color:var(--text-secondary); font-size:.875rem; }
.potok-torrent-page .torrent-loading-modal__close { position:absolute; top:.5rem; right:.5rem; width:44px; height:44px; }
@media (max-width: 30rem) {
  .potok-torrent-page .torrent-loading-modal__body { flex-direction:column; padding:1rem 0 0; text-align:center; }
  .potok-torrent-page .torrent-loading-modal__copy { max-width:100%; }
}
@keyframes potok-torrent-shimmer {
  from { background-position: 100% 0; }
  to { background-position: 0 0; }
}
@keyframes potok-torrent-spin {
  from { transform:rotate(0deg); }
  to { transform:rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .potok-torrent-page .skeleton-pulse,
  .potok-torrent-page .torrent-loading-modal__spinner-track { animation: none; }
  .potok-torrent-page .stream-row { transition:none; }
}
`;
