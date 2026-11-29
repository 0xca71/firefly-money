import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('app/assets/money.css', 'utf8');

describe('sheet footer', () => {
  it('never paints its own background (themes tint the sheet, not the footer)', () => {
    const rules = css.split('\n').filter(l => /\.drawer footer \{/.test(l) && /background:/.test(l));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(r, r).toMatch(/background: transparent/);
    expect(css).not.toMatch(/\.drawer footer \{[^}]*background: var\(--bg\)/);
  });
  it('trims the phone footer and body padding', () => {
    expect(css).toMatch(/\.drawer footer \{ padding-bottom: calc\(12px \+ env\(safe-area-inset-bottom\)\); \}/);
    expect(css).toMatch(/\.drawer \.body \{ padding-top: 8px; \}/);
  });
  it('lets a row with a second line wrap instead of truncating it', () => {
    expect(css).toMatch(/\.drawer \.row \.name:has\(> \.sub-s\) \{ white-space: normal/);
  });
});
