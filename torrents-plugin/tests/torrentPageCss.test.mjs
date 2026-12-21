import assert from "node:assert/strict";
import test from "node:test";
import { torrentPageCss as css } from "../ui/styles.js";

test("page rules stay local, including inside media queries", () => {
  assert.doesNotMatch(css, /z-?index|isolation\s*:|@import|@layer/i);
  for (const [, selector] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)) {
    const rule = selector.trim();
    if (/^@media |^@keyframes potok-torrent-|^(from|to)$/.test(rule)) continue;
    for (const part of rule.split(/,(?![^()]*\))/)) {
      assert.match(part.trim(), /^\.potok-torrent-page\b/, rule);
    }
  }
});

test("only the preview stage and its surface receive plugin sizing", () => {
  const stageRules = [...css.matchAll(/([^{}]*\.streams-media-stage(?:--preview|__surface)?\s*)\{([^}]*)\}/g)];
  assert.ok(stageRules.some(([, selector, body]) =>
    selector.includes(".streams-media-stage--preview") && /height:\s*0;/.test(body)));
  assert.ok(stageRules.some(([, selector]) => selector.includes(".streams-media-stage__surface")));
  for (const [, selector] of stageRules) {
    assert.match(selector.trim(), /^\.potok-torrent-page \.streams-media-stage--preview(?: > \.streams-media-stage__surface)?$/);
  }
});

test("episode group headings stay in normal flow inside the scrolling list", () => {
  assert.doesNotMatch(css, /\.season-section-header--sticky/);
  assert.doesNotMatch(css, /\.season-section-header\b[^{]*\{[^}]*position:\s*(sticky|fixed|absolute)/);
  assert.match(css, /\.episode-popup-rows-scroll[^{]*\{[^}]*overflow-y:\s*auto/);
});

test("release and file loading use the Web skeleton dimensions and motion tokens", () => {
  const sizes = {
    title: ["75%", "1rem"],
    badge: ["3.75rem", "1.25rem"],
    size: ["5rem", "1.25rem"],
    "text-small": ["6.25rem", "0.75rem"],
    "text-xs": ["3.75rem", "0.75rem"],
  };
  for (const [name, [width, height]] of Object.entries(sizes)) {
    const body = css.match(new RegExp(`\\.skeleton-${name}\\s*\\{([^}]*)\\}`))?.[1];
    assert.ok(body?.includes(`width: ${width};`), name);
    assert.ok(body.includes(`height: ${height};`), name);
  }
  assert.match(css, /\.skeleton-pulse\s*\{[^}]*var\(--loading-skeleton-gradient\)[^}]*200% 100%[^}]*var\(--loading-skeleton-duration\)/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.skeleton-pulse[^{]*\{[^}]*animation: none/);
  assert.match(css, /\.torrent-files-loading__rows\s*\{[^}]*padding: var\(--space-l\)/);
  assert.match(css, /\.skeleton--tall\s*\{[^}]*height: 22\.5rem/);
});

test("responsive layout preserves separate sidebar, card and compact control breakpoints", () => {
  assert.match(css, /grid-template-columns: 22\.5rem minmax\(0, 1fr\)/);
  assert.match(css, /max-width: 79\.9375rem[\s\S]*\.streams-page-sidebar\s*\{[^}]*display: none/);
  assert.match(css, /max-width: 768px[\s\S]*\.file-card-row\s*\{[^}]*min\(8\.75rem, 45%\)/);
  assert.match(css, /max-width: 600px[\s\S]*\.filter-btn-trigger[^{]*\{[^}]*width: 2\.375rem/);
  assert.match(css, /:focus-visible[^{]*\{[^}]*var\(--kit-focus-ring\)/);
});
