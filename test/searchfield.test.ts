// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/* The More-sheet search field and the desktop sidebar search read as inputs: a 1px border at >= 3:1 (WCAG 1.4.11) against the panel. */
const css = readFileSync(new URL('../app/assets/money.css', import.meta.url).pathname, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const hex = (v: string): number[] => [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16));
const lum = (c: number[]) => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mix = (a: number[], p: number, b: number[]) => a.map((v, i) => v * p + b[i] * (1 - p));

describe('search field edge', () => {
  it('both search fields use the --field-edge border', () => {
    expect(css).toMatch(/\.sheet-search \{[^}]*border: 1px solid var\(--field-edge\)/);
    expect(css).toMatch(/\.side-search \{[^}]*border: 1px solid var\(--field-edge\)/);
    expect(css).toMatch(/--field-edge: color-mix\(in srgb, var\(--muted\) 75%, var\(--panel\)\)/);
  });
  it('the border clears 3:1 on the panel in every solid theme', () => {
    const themes = [...css.matchAll(/html\[data-theme="([a-z]+)"\]\s*\{([^}]*)\}/g)].filter(m => /--panel:\s*#[0-9a-f]{6}/i.test(m[2]) && /--muted:\s*#[0-9a-f]{6}/i.test(m[2]));
    expect(themes.length).toBeGreaterThan(5);
    for (const m of themes) {
      const panel = hex(/--panel:\s*(#[0-9a-f]{6})/i.exec(m[2])![1]), muted = hex(/--muted:\s*(#[0-9a-f]{6})/i.exec(m[2])![1]);
      expect(ratio(mix(muted, .75, panel), panel), m[1]).toBeGreaterThanOrEqual(3);
    }
  });
});
