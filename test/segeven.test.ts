import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('app/assets/money.css', 'utf8');
const loans = readFileSync('app/src/pages/loans.ts', 'utf8');

describe('equal-width segmented control', () => {
  it('is a grid of equal columns that goes 2x2 on narrow screens', () => {
    expect(css).toMatch(/\.seg\.even \{ display: grid; grid-auto-flow: column; grid-auto-columns: minmax\(0, 1fr\)/);
    expect(css).toMatch(/\.seg\.even\.q4 \{ grid-auto-flow: row; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  });
  it('is used by the loan strategy pills, which sit above the two fields', () => {
    expect(loans).toContain('class="seg even q4"');
    expect(loans.indexOf('seg even q4')).toBeLessThan(loans.indexOf('grid2 stack-s even-f'));
    expect(css).toMatch(/\.grid2\.even-f :is\(select, input\) \{[^}]*height: 42px/);
  });
});
