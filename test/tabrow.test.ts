import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('app/assets/money.css', 'utf8');
const dom = readFileSync('app/src/core/dom.ts', 'utf8');
const router = readFileSync('app/src/core/router.ts', 'utf8');
const pages = readdirSync('app/src/pages').map(f => [f, readFileSync('app/src/pages/' + f, 'utf8')]);

describe('tab strip and view switch share one row', () => {
  it('head() puts a page view switch in the tab strip row, not under it', () => {
    expect(dom).toMatch(/const tabRow = .*class="tabrow"/);
    expect(dom).toMatch(/export function head\([^)]*side\?/);
    expect(dom).toMatch(/role="group" aria-label="\$\{label\}"/);
    expect(dom).toMatch(/aria-pressed="\$\{on \? 'true' : 'false'\}" aria-label="\$\{label\}" title="\$\{label\}"/);
  });
  it('no page stacks a seg row right under the hub tabs', () => {
    const stacked = pages.filter(([, s]) => /class="seg" style="margin:-8px 0 20px"/.test(s) && /\bhead\(/.test(s) && /Tabs|bills/.test(s)).map(([f]) => f);
    expect(stacked).not.toContain('bills.ts');
    expect(pages.find(([f]) => f === 'bills.ts')![1]).toMatch(/head\('Bills'[\s\S]*, sw\)/);
  });
  it('the row is one flex line: tabs left, switch right, equal height, 44px targets on phones', () => {
    expect(css).toMatch(/\.tabrow \{ display: flex; align-items: stretch;/);
    expect(css).toMatch(/\.tabrow > \.vsw \{ margin: 0 0 0 auto; flex: none; flex-wrap: nowrap;/);
    expect(css).toMatch(/max-width: 600px\) \{ \.vsw button \{ min-width: 44px; min-height: 44px;/);
  });
  it('the row does not re-animate, and the tab strip is still carried between pages', () => {
    expect(css).toContain('> .pg > :not(.tabs, .tabrow)');
    expect(router).toContain(":scope > .pg > .tabrow > .tabs");
    expect(router).toContain("filter(a => !a.matches('.opill'))");
  });
});
