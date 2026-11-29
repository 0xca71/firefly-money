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
  it('animates only the hovered, non-current icon: spring lift + scale, own motion per icon, pointer-only and never with Reduce motion', () => {
    const blk = css.slice(css.indexOf('@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {\n    .side { --spring'));
    expect(blk).toContain('{ scale: 1.12; translate: 0 -1px; color: var(--accent); animation: ic-wiggle .6s var(--spring); }');
    expect(blk).toContain('.side .nav a:not(.on)[data-ic=settings]:hover svg { animation: ic-gear .8s var(--ease-glide); }');
    expect(blk).toContain('@keyframes ic-gear { 55% { rotate: 80deg; } }');
    for (const k of ['hop', 'swap', 'pop', 'spin', 'sway', 'rise', 'grow', 'tilt', 'quarter', 'bounce', 'twinkle', 'blink', 'search', 'side']) expect(blk).toContain('@keyframes ic-' + k + ' ');
    expect(css).not.toContain('--dock');
    expect(dock).not.toContain('--dock');
    expect(readFileSync('app/src/core/dom.ts', 'utf8')).toContain('data-ic="${ic}"');
  });
  it('collapsed rail keeps Open Firefly III and Sign out as icons, centred like Hide amounts, with the arrow animating on its own', () => {
    const html = readFileSync('app/index.html', 'utf8');
    expect(html).toMatch(/<a id="ffLink" data-ic="external"[^>]*><svg[^>]*aria-hidden="true">.*<g class="ic-a">.*<\/svg><span>Open Firefly III<\/span><\/a>/);
    expect(html).toMatch(/<button type="button" data-ic="signout"[^>]*><svg[^>]*aria-hidden="true">.*<g class="ic-a">.*<\/svg><span>Sign out<\/span><\/button>/);
    expect(html.indexOf('id="ffLink"')).toBeGreaterThan(html.indexOf('<div class="toggles">'));
    expect(css).toContain('html.side-mini .side .foot .toggles :is(button, a) { padding-left: 12.5px; padding-right: 0; }');
    expect(css).not.toContain('.side .foot > :is(#ffLink, button)');
    expect(css).toContain('@keyframes ic-arrow-ne { 40% { translate: 2.5px -2.5px; } }');
    expect(css).toContain('@keyframes ic-arrow-out { 40% { translate: 4px 0; } }');
    expect(dock).toContain(".foot .toggles :is(button, a)'");
  });

});
