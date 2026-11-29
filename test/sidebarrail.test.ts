import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('app/assets/money.css', 'utf8');
const dock = readFileSync('app/src/features/dock.ts', 'utf8');

describe('Collapsed sidebar rail', () => {
  it('leaves a 40px icon column (16 margin + 1 border + 8 padding each side)', () => {
    expect(css).toContain('html.side-mini .app { grid-template-columns: 74px 1fr; }');
  });
  it('makes each folded link a 36px circle on a 36px pitch (no gap), and a clipped label cannot widen it', () => {
    expect(css).toMatch(/html\.side-mini \.side \.nav \{ grid-template-columns: minmax\(0, 1fr\); gap: 0; \}/);
    expect(css).toMatch(/html\.side-mini \.side \.nav a \{ padding-left: 9\.5px; padding-right: 0; width: 36px; min-height: 36px; margin-inline: auto; border-radius: 50%; \}/);
  });
  it('centres the panel toggle in the 40px column: margin-right = 20px minus half its (height-clamped) width', () => {
    expect(css).toContain('html.side-mini .side-tg { --tg-w: min(30px, var(--row, 30px)); margin-right: calc(20px - var(--tg-w) / 2); }');
    expect(css).not.toMatch(/html\.side-mini \.side-tg \{ margin-right: 4px/);
  });
  it('animates only the hovered, non-current icon: accent plus a motion of its own parts, pointer-only and never with Reduce motion', () => {
    const blk = css.slice(css.indexOf('@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {\n    .side :is(.nav a, .side-search'));
    expect(blk).toContain('{ color: var(--accent); }');
    expect(blk).not.toMatch(/scale: 1\.\d+; translate/);
    expect(blk).not.toMatch(/animation:[^;]*steps\(/);
    expect(blk).toContain('[data-ic=budgets]:hover .p1 { animation: ic-tick .9s cubic-bezier');
    expect(blk).toContain('.side .nav a:not(.on)[data-ic=overview]:hover .p1 { animation: ic-roof');
    expect(blk).toContain('.side .nav a:not(.on)[data-ic=settings]:hover .p1 { animation: ic-spin');
    expect(blk).toContain('[data-ic=eye]:hover .p1 { animation: ic-look');
    for (const k of ['roof', 'pass', 'pass-r', 'draw', 'head', 'tick', 'bar', 'glow', 'swipe', 'tile', 'spin', 'pulse', 'look', 'lens', 'handle', 'div', 'launch', 'exit']) expect(blk).toContain('@keyframes ic-' + k + ' ');
    expect(css).not.toContain('--dock');
    expect(dock).not.toContain('--dock');
    expect(readFileSync('app/src/core/dom.ts', 'utf8')).toContain('data-ic="${ic}"');
  });
  it('gives Insights its own bulb icon instead of the eye of Hide amounts, and each animated icon has its parts', () => {
    const dom = readFileSync('app/src/core/dom.ts', 'utf8');
    expect(dom).toContain("['unusual', 'Unusual charges', 'bulb']");
    expect(dom).toMatch(/\n  bulb: html`/);
    for (const k of ['overview', 'transactions', 'review', 'budgets', 'bills', 'forecast', 'reports', 'accounts', 'categories', 'settings', 'eye', 'eyeoff', 'bulb'])
      expect(dom, k).toMatch(new RegExp('\\n  ' + k + ': html`[^\\n]*class="p1"'));
    const index = readFileSync('app/index.html', 'utf8');
    expect(index).toContain('<circle class="p1" cx="11" cy="11" r="7"/><path class="p2"');
    expect(index).toContain('<path class="p1" d="M9.5 4.5v15"/><path class="p2"');
  });
  it('collapsed rail keeps Open Firefly III and Sign out as icons, centred like Hide amounts, with the arrow animating on its own', () => {
    const html = readFileSync('app/index.html', 'utf8');
    expect(html).toMatch(/<a id="ffLink" data-ic="external"[^>]*><svg[^>]*aria-hidden="true">.*<g class="ic-a">.*<\/svg><span>Open Firefly III<\/span><\/a>/);
    expect(html).toMatch(/<button type="button" data-ic="signout"[^>]*><svg[^>]*aria-hidden="true">.*<g class="ic-a">.*<\/svg><span>Sign out<\/span><\/button>/);
    expect(html.indexOf('id="ffLink"')).toBeGreaterThan(html.indexOf('<div class="toggles">'));
    expect(css).toContain('html.side-mini .side .foot .toggles :is(button, a) { padding-left: 12.5px; padding-right: 0; }');
    expect(css).not.toContain('.side .foot > :is(#ffLink, button)');
    expect(dock).toContain(".foot .toggles :is(button, a)'");
  });

  it('page push/pop never shows two pages through each other: the old one is gone before the new one comes in', () => {
    expect(css).toContain('@keyframes vtPushOut { to { transform: translateX(-20px); opacity: 0; } }');
    expect(css).toContain('@keyframes vtPushIn { from { transform: translateX(32px); opacity: 0; } }');
    expect(css).not.toContain('translateX(-28%)');
  });
});
