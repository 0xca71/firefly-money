import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { patchChildren, patchInto } from '../app/src/core/patch';
import { drawNav } from '../app/src/core/dom';

const frag = (h: string) => { const t = document.createElement('template'); t.innerHTML = h; return t.content; };
const page = (month: string, tab: string, spent: string, extra = '') =>
  `<div class="head"><div class="head-text"><h1>Budgets</h1><div class="sub-slot"><p class="sub">Plan</p></div></div><div class="actions"><button>Customize</button></div></div>` +
  `<div class="pg"><div class="tabs" aria-label="Plan"><a href="#/budgets" class="${tab === 'b' ? 'on' : ''}">Budgets</a><a href="#/piggy" class="${tab === 'p' ? 'on' : ''}">Piggy</a></div>` +
  `<div class="month"><button aria-label="Previous month">‹</button><span><i>${month}</i></span><button aria-label="Next month">›</button></div>` +
  `<div class="kpi" data-w="spent"><span class="num">${spent}</span></div><div class="kpi" data-w="left"><span class="num">$100</span></div>${extra}</div>`;
let view: HTMLElement;
const ids = (sel: string) => [...view.querySelectorAll(sel)];
beforeEach(() => { document.body.innerHTML = '<main id="view"></main>'; view = document.getElementById('view')!; view.innerHTML = page('Nov 2026', 'b', '$10'); });

describe('patching the page on screen', () => {
  it('another month keeps the title row, month picker, tab strip and the tile that did not change', () => {
    const before = ['.head', '.head h1', '.actions button', '.tabs', '.tabs a', '.month', '.month button', '.kpi[data-w=left]', '.pg'].map(s => view.querySelector(s));
    patchChildren(view, frag(page('Oct 2026', 'b', '$250')));
    const after = ['.head', '.head h1', '.actions button', '.tabs', '.tabs a', '.month', '.month button', '.kpi[data-w=left]', '.pg'].map(s => view.querySelector(s));
    after.forEach((n, i) => expect(n).toBe(before[i]));
    expect(view.querySelector('.month i')!.textContent).toBe('Oct 2026');
    expect(view.querySelector('.kpi[data-w=spent] .num')!.textContent).toBe('$250');
  });
  it('a tab switch changes only the lit tab and what is below the strip', () => {
    const tabs = ids('.tabs a');
    patchChildren(view, frag(page('Nov 2026', 'p', '$10', '<section class="panel"><h2>Piggy</h2></section>')));
    expect(ids('.tabs a')).toEqual(tabs);
    expect(tabs[0].classList.contains('on')).toBe(false); expect(tabs[1].classList.contains('on')).toBe(true);
    expect(view.querySelector('.panel h2')!.textContent).toBe('Piggy');
  });
  it('a tile whose markup is the same is not touched at all', () => {
    const n = view.querySelector('.kpi[data-w=left]')!, mo = new MutationObserver(() => {}); mo.observe(n, { attributes: true, childList: true, subtree: true, characterData: true });
    patchChildren(view, frag(page('Oct 2026', 'b', '$250')));
    expect(mo.takeRecords()).toEqual([]);
  });
  it('pairs rows by their id when the order changes, and removes what is gone', () => {
    view.innerHTML = '<table><tbody><tr data-gid="1"><td>a</td></tr><tr data-gid="2"><td>b</td></tr><tr data-gid="3"><td>c</td></tr></tbody></table>';
    const [r1, r2, r3] = ids('tr');
    patchChildren(view, frag('<table><tbody><tr data-gid="3"><td>c</td></tr><tr data-gid="1"><td>A</td></tr></tbody></table>'));
    expect(ids('tr')).toEqual([r3, r1]);
    expect(r1.textContent).toBe('A'); expect(r2.isConnected).toBe(false);
  });
  it('keeps what the person is doing: a field they are in, an opened details, a swipe already bound', () => {
    view.innerHTML = '<input id="q" value=""><details><summary>More</summary>x</details><table><tr data-gid="9" data-sw="1"></tr></table>';
    const q = view.querySelector<HTMLInputElement>('#q')!, d = view.querySelector('details')!, tr = view.querySelector('tr')!;
    q.focus(); q.value = 'cof'; d.open = true;
    patchChildren(view, frag('<input id="q" value=""><details><summary>More</summary>x</details><table><tr data-gid="9"></tr></table>'));
    expect(view.querySelector('#q')).toBe(q); expect(q.value).toBe('cof'); expect(d.open).toBe(true); expect(tr.getAttribute('data-sw')).toBe('1');
  });
  it('an untouched field follows the new drawing', () => {
    view.innerHTML = '<input id="q" value="a">';
    patchChildren(view, frag('<input id="q" value="b">'));
    expect(view.querySelector<HTMLInputElement>('#q')!.value).toBe('b');
  });
  it('a month label that is sliding keeps its ghosts and class', () => {
    const s = view.querySelector('.month > span')!; s.classList.add('msliding'); s.innerHTML = '<i>Oct 2026</i><span class="mghost">x</span>';
    patchChildren(view, frag(page('Oct 2026', 'b', '$10')));
    expect(view.querySelector('.month > span')).toBe(s); expect(s.classList.contains('msliding')).toBe(true); expect(s.querySelector('.mghost')).not.toBeNull();
  });
  it('reports the parts it had to add', () => {
    const marks = { added: [] as Element[] };
    patchChildren(view, frag(page('Nov 2026', 'b', '$10', '<section class="panel">new</section>')), marks);
    expect(marks.added.map(e => e.className)).toEqual(['panel']);
  });
  it('the title row of another page is patched into the same element', () => {
    const head = view.querySelector('.head')!, h1 = view.querySelector('h1')!;
    patchInto(head, frag(page('x', 'b', '$1').replace('<h1>Budgets</h1>', '<h1>Bills</h1>')).querySelector('.head')!);
    expect(view.querySelector('.head')).toBe(head); expect(view.querySelector('h1')).toBe(h1); expect(h1.textContent).toBe('Bills');
  });
});

describe('the pill behind a tab', () => {
  it('stays when the strip is patched, and so does the class that marks the strip', () => {
    view.innerHTML = '<div class="tabs pilled"><i class="opill" style="left:4px"></i><a class="on" href="#/a">A</a><a href="#/b">B</a></div>';
    const pill = view.querySelector('.opill')!, links = ids('.tabs a');
    patchChildren(view, frag('<div class="tabs"><a href="#/a">A</a><a class="on" href="#/b">B</a></div>'));
    expect(view.querySelector('.opill')).toBe(pill); expect(ids('.tabs a')).toEqual(links);
    expect(view.querySelector('.tabs')!.classList.contains('pilled')).toBe(true);
    expect(links[1].classList.contains('on')).toBe(true); expect(links[0].classList.contains('on')).toBe(false);
  });
});

describe('the sidebar', () => {
  it('is drawn once; going to another page only moves the lit item', () => {
    document.body.innerHTML = '<nav id="nav"></nav><div id="navFoot"></div><div id="tabbar"></div><main id="view"></main>';
    drawNav('');
    const links = [...document.querySelectorAll('#nav a')];
    expect(links.length).toBeGreaterThan(5);
    drawNav('budgets');
    expect([...document.querySelectorAll('#nav a')]).toEqual(links);
    expect(document.querySelector('#nav a.on')!.getAttribute('href')).toBe('#/budgets');
    drawNav('piggy');      // a tab of the Budgets hub: the item stays lit
    expect(document.querySelector('#nav a.on')!.getAttribute('href')).toBe('#/budgets');
    drawNav('settings');
    expect(document.querySelector('#nav a.on')).toBeNull(); expect(document.querySelector('#navFoot a.on')).not.toBeNull();
  });
});

describe('the router redraws in place', () => {
  const router = readFileSync('app/src/core/router.ts', 'utf8'), css = readFileSync('app/assets/money.css', 'utf8');
  it('patches a refresh, a month or range change and another query of the page on screen instead of replacing it', () => {
    expect(router).toContain('patchView(v, next, marks)');
    expect(router).toContain('patchView(v, saved.frag, marks)');
    expect(router).toMatch(/const sameQuery = fresh && !inPlace && live && !dir && samePath/);
  });
  it('keeps the title row and the hub tab strip across pages, and never swaps the page for a placeholder on the same page', () => {
    expect(router).toContain('carryTabs(v, next); carryHead(v, next);');
    expect(router).toMatch(/if \(!opts\.quiet && !month && !hold\) S\.skelT/);
  });
  it('only the page below the title row and tab strip enters', () => {
    expect(css).toContain('#view.enter > :not(.head, .pg), #view.enter > .pg > :not(.tabs, .tabrow)');
  });
});
