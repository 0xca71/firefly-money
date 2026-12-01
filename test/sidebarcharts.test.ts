import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const dash = readFileSync('app/src/features/dashboard.ts', 'utf8'), ov = readFileSync('app/src/pages/overview.ts', 'utf8'), router = readFileSync('app/src/core/router.ts', 'utf8');

describe('folding the sidebar leaves the charts alone', () => {
  const handler = dash.slice(dash.indexOf("addEventListener('resize', (() => {"), dash.indexOf('// Moving cards in Customize'));
  it('a new column count redraws in place: the page key stays, so the tiles are patched, not rebuilt', () => {
    expect(handler).toMatch(/route\(\{ quiet: true, relayout: true \}\)/);
    expect(handler).not.toMatch(/pageKey = ''/);
  });
  it('that redraw waits for the data instead of dropping cards to placeholders', () => {
    expect(router).toMatch(/paint\.relayout = !!opts\.relayout/);
    expect(ov).toMatch(/sleep\(paint\.month \|\| paint\.relayout \? 2500 : 60\)/);
  });
  it('a card is only swapped when its content changed, not the sizes the page fitted its charts to', () => {
    expect(ov).toMatch(/if \(!sameTile\(o, news\[i\]\)\)/);
    const f = ov.slice(ov.indexOf('function sameTile('), ov.indexOf('function fillIn('));
    for (const x of ["'--sx'", "'--sy'", "'max-height'", 'preserveAspectRatio', 'details.chart-data', '.sk-box']) expect(f).toContain(x);
  });
  it('the odd-charges row survives that redraw', () => {
    expect(ov).toMatch(/unusualKept && unusualKept\.key/);
  });
});
