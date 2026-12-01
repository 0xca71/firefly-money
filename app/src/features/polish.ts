import { html } from '../core/html';
import { api, eachLimited } from '../core/api';
import { App, S, arr, el, money0, sameName } from '../core/base';
import { toast } from '../core/dom';
import { normGroup, tidyDays } from '../core/feed';
import { glideRows, rowTops } from '../core/morph';
import { lists } from '../core/lists';
import { type RouteInfo, VIEWS, parseHash, route } from '../core/router';
import { openPalette } from './palette';
import { bindSwipe } from './phone';
import { newTx } from './txform';

/* Polish: prefetch on hover, after-paint effects, chart tooltips, quick add and keyboard shortcuts,
   payee memory, undo for deletes, instant rules filter. */
export const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Prefetch a page's data when hovering its link ---------- */
const prefetched: any = {};
function prefetch(name: string) {
  if (!VIEWS[name] || name === (parseHash().name) || Date.now() - (prefetched[name] || 0) < 30000) return;
  prefetched[name] = Date.now();
  Promise.resolve().then(() => VIEWS[name]({ name, id: '', q: {} }, () => {})).catch(() => {});
}

/* ---------- After every page paint ---------- */
function afterPaint(r: RouteInfo, o: { quiet?: boolean } = {}) {
  if (!o.quiet) { countUp(); playIn(); }
  bindChart();
  bindSwipe();
  if (App.fillStrip) App.fillStrip();       // Transactions: a month strip that came before its page was on screen
  if (App.afterPaint2) App.afterPaint2(r);
}
// A tab you've seen before comes back from memory without a paint: play its entrance all the same
function replayIn() { countUp(); playIn(); }
// Every page you open eases in, first visit or not: cards rise one after another, lines draw, bars grow, donuts and
// rings sweep round (the animations are in money.css under .anim). Refreshes of the page you're on don't replay it.
let animT = 0;
function playIn() {
  if (reduceMotion) return;
  const v = el('view');
  v.querySelectorAll<HTMLElement>(':scope :is(.hero, .kpi, .panel, .insight)').forEach((n, i) => n.style.setProperty('--i', String(Math.min(i, 10))));
  // Inside a page slide the whole page is already moving: cards rising on top of that reads as a stutter, so then only
  // the charts draw in
  v.classList.toggle('calm', document.documentElement.classList.contains('vt-page'));
  v.classList.remove('anim'); void v.offsetWidth; v.classList.add('anim');
  // Take .enter off with it: without .anim the page's own fade-in rules apply again and would play a second time (a flicker)
  clearTimeout(animT); animT = window.setTimeout(() => v.classList.remove('anim', 'enter'), 2600);
}
function countUp() {
  if (reduceMotion) return;
  document.querySelectorAll<HTMLElement>('#view [data-count]').forEach(node => {
    const target = parseFloat(node.dataset.count!); if (!isFinite(target) || Math.abs(target) < 1) return;
    const t0 = performance.now(), dur = 520;
    node.dataset.cu = String(t0);        // a newer count on this number takes over: two loops never fight
    const step = (now: number) => {
      if (node.dataset.cu !== String(t0)) return;
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      node.textContent = money0(target * e);
      if (p < 1 && node.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const charted = new WeakSet<Element>();       // a chart that stays on screen through a redraw is bound once
function bindChart() {
  document.querySelectorAll<HTMLElement>('#view svg.flowchart').forEach(svg => {
    if (charted.has(svg)) return; charted.add(svg);
    svg.addEventListener('mousemove', e => {
      const hit = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); const tip = el('tip');
      if (!hit) { tip.hidden = true; return; }
      const d = (S.chartData || [])[Number(hit.dataset.i)]; if (!d) return;
      tip.innerHTML = String(html`<strong>${d.label}</strong><br>Earned ${money0(d.income)}<br>Spent ${money0(d.spend)}<br>Kept ${money0(d.income - d.spend)}`);
      tip.hidden = false;
      // Pin the tip centred above the hovered month rather than at the cursor, so it never covers a neighbour's bars
      const col = (hit.closest('.col')?.querySelector('.band') || hit).getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight;
      tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, col.left + col.width / 2 - w / 2)) + 'px';
      tip.style.top = (col.top - hgt - 8 >= 8 ? col.top - hgt - 8 : col.bottom + 8) + 'px';
    });
    svg.addEventListener('mouseleave', () => { el('tip').hidden = true; });
    svg.addEventListener('click', e => {
      const hit = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); const d = hit && (S.chartData || [])[Number(hit.dataset.i)];
      if (!d || !d.go) return;
      el('tip').hidden = true;
      const [kind, a, b] = d.go.split(':');
      if (kind === 'month') { S.all = false; S.y = +a; S.m = +b; route(); }
      if (kind === 'report') location.hash = '#/reports?start=' + a + '&end=' + b;
    });
  });
}

/* ---------- Hover tooltips for chart points ---------- */
let touchAt = 0;   // a tap also sends a mousemove; the tap already placed the tip above the finger
let moveRaf = 0, moveEv: MouseEvent | null = null;
document.addEventListener('mousemove', e => {      // at most once a frame: reading the tip's size forces a layout
  moveEv = e;
  if (!moveRaf) moveRaf = requestAnimationFrame(() => { moveRaf = 0; if (moveEv) placeTip(moveEv); });
}, { passive: true });
function placeTip(e: MouseEvent) {
  if (Date.now() - touchAt < 800) return;
  const t = e.target && (e.target as HTMLElement).closest ? (e.target as HTMLElement).closest('[data-tip]') : null, tip = el('tip');
  if (!t) { if (tip.dataset.src === 'pt') { tip.hidden = true; tip.dataset.src = ''; } return; }
  tip.textContent = t.getAttribute('data-tip'); tip.dataset.src = 'pt'; tip.hidden = false;
  const w = tip.offsetWidth, hgt = tip.offsetHeight;
  tip.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px';
  tip.style.top = (e.clientY + hgt + 20 > innerHeight ? e.clientY - hgt - 12 : e.clientY + 14) + 'px';
}
document.addEventListener('scroll', () => { const tip = el('tip'); if (tip.dataset.src === 'pt') tip.hidden = true; }, true);
// Ring charts: the slice under the pointer stands out, with its row in the list beside it; on a phone a tap on any chart point shows its tip above the finger
let ringT: ReturnType<typeof setTimeout> | undefined;
function ringHot(seg: Element | null) {
  if (seg instanceof HTMLElement && seg.matches('.part[data-cat]')) {
    const d = seg.closest('.share')?.querySelector('.donut');
    seg = d ? [...d.querySelectorAll<HTMLElement>('.seg:not(.tag-seg)')].find(x => x.dataset.cat === (seg as HTMLElement).dataset.cat) || null : null;
  }
  document.querySelectorAll('.donut.hot').forEach(d => { if (!seg || !d.contains(seg)) {
    d.classList.remove('hot'); d.querySelectorAll('.cat-expanded,.tag-show').forEach(x => x.classList.remove('cat-expanded', 'tag-show'));
    d.closest('.share')?.querySelectorAll('.part.hot').forEach(p => p.classList.remove('hot'));
  } });
  if (!seg) return;
  const d = seg.closest('.donut')!;
  d.classList.add('hot'); d.querySelectorAll('.seg:not(.tag-seg)').forEach(x => x.classList.toggle('on', x === seg));
  const cat = (seg as HTMLElement).dataset.cat;
  const tags = [...d.querySelectorAll<HTMLElement>('.tag-seg')].filter(x => !!cat && x.dataset.parent === cat);
  (seg as HTMLElement).classList.toggle('cat-expanded', tags.length > 0);
  d.querySelectorAll<HTMLElement>('.tag-seg').forEach(x => x.classList.toggle('tag-show', !!cat && x.dataset.parent === cat));
  d.closest('.share')?.querySelectorAll<HTMLElement>('.part').forEach(p => p.classList.toggle('hot', p.dataset.cat === cat));
}
document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest('.donut .tag-seg.tag-show')) return;
  ringHot(target?.closest('.donut .seg:not(.tag-seg)[data-tip], .share .part[data-cat]') || null);
});
document.addEventListener('pointerup', e => {
  if (e.pointerType === 'mouse') return;
  touchAt = Date.now();
  const seg = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip]') : null, tip = el('tip');
  if (!seg?.matches('.donut .tag-seg.tag-show')) {
    const category = seg && (seg.matches('.donut .seg:not(.tag-seg), .share .part[data-cat]')) ? seg : null;
    ringHot(category);
  }
  clearTimeout(ringT);
  if (!seg) { if (tip.dataset.src === 'ring' || tip.dataset.src === 'pt') tip.hidden = true; return; }
  tip.textContent = seg.getAttribute('data-tip'); tip.dataset.src = 'ring'; tip.hidden = false;
  const w = tip.offsetWidth, hgt = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2)) + 'px';
  tip.style.top = (e.clientY - hgt - 18 >= 8 ? e.clientY - hgt - 18 : e.clientY + 18) + 'px';
  ringT = setTimeout(() => { tip.hidden = true; ringHot(null); }, 2500);
});

/* ---------- Drill-down: numbers, labels and slices in charts that open what's behind them ---------- */
// Any element with data-go opens it when clicked: a page (#/transactions?category=…), a month of the Overview
// (month:y:m), a Reports range (report:start:end) or one transaction (tx:id). On a phone a chart point's first tap shows its tip, with a hint,
// and a second tap on it opens it (so a tip can be read without leaving the page); rows and amounts open at once.
let goArm: { node: Element, at: number } | null = null, lastPointer = 'mouse';
document.addEventListener('pointerdown', e => { lastPointer = e.pointerType || 'mouse'; }, true);
export function drill(go: string) {
  const [kind, a, b] = go.split(':');
  el('tip').hidden = true;
  if (kind === 'month') { S.all = false; S.y = +a; S.m = +b; if (location.hash.replace(/^#\/?/, '') === '') route(); else location.hash = '#/'; return; }
  if (kind === 'tx') { App.editTx(a); return; }
  if (kind === 'report') { location.hash = '#/reports?start=' + a + '&end=' + b; return; }
  if (go === location.hash) route(); else location.hash = go;
}
document.addEventListener('click', e => {
  const t = e.target instanceof Element ? e.target.closest<HTMLElement | SVGElement>('[data-go]') : null;
  if (!t || t.closest('svg.flowchart')) return;          // the cash-flow bars have their own handler (bindChart)
  // A link or button inside the row (a category's name) does its own thing
  const inner = (e.target as Element).closest('a[href], button, input, select, label');
  if (inner && t.contains(inner) && inner !== t) return;
  const go = t.getAttribute('data-go'); if (!go) return;
  // On touch, the first tap expands a category into its tags. Keep the chart open so the next tap can inspect a tag;
  // category transactions remain available from the category name in the legend.
  if (lastPointer !== 'mouse' && t.matches('.donut [data-cat].cat-expanded')) { e.preventDefault(); return; }
  if (lastPointer !== 'mouse' && t.hasAttribute('data-tip')) {
    if (!goArm || goArm.node !== t || Date.now() - goArm.at > 2500) {
      goArm = { node: t, at: Date.now() };
      const tip = el('tip'); if (!tip.hidden && !/Tap again/.test(tip.textContent || '')) tip.textContent += '\nTap again to open';
      return;
    }
  }
  goArm = null; e.preventDefault();
  drill(go);
});

/* ---------- Quick add + keyboard shortcuts ---------- */
export async function quickAdd() { await lists(); const r = parseHash(); await newTx(r.name === 'account' && r.id ? { account: r.id } : {}); }
export const typing = (e: Event) => { const t = e.target as HTMLElement | null; return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); };
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!el('app').hidden) openPalette(); return; }
  if (el('app').hidden || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (el('drawer').classList.contains('open') || !el('palette').hidden || el<HTMLDialogElement>('confirm').open) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); quickAdd(); }
  if (e.key === '/') { e.preventDefault(); const s = document.querySelector<HTMLInputElement>('#view .search input'); if (s) s.focus(); else openPalette(); }
});

/* ---------- Payee memory: fill category/budget from the last time ---------- */
export async function payeeFill(i: number, name: string) {
  const f = S.form; if (!f || !name || !name.trim()) return;
  const L = S.lists!, pool = f.type === 'withdrawal' ? L.expense : L.revenue;
  const acc = pool.find(a => sameName(a.name, name)); if (!acc) return;
  try {
    const res = await api('/accounts/' + acc.id + '/transactions', { params: { limit: 25, page: 1 } });
    const mine = arr(res).map(normGroup).flatMap(g => g.splits).filter(x => x.source_id === acc.id || x.destination_id === acc.id);
    const s = mine.find(x => x.category) || mine[0];       // most recent one that was categorized
    const tagged = mine.find(x => x.tags.length);          // latest tagged movement for this payee
    if ((!s && !tagged) || !S.form || S.form !== f) return;
    const card = document.querySelector<HTMLElement>('#txForm .split[data-i="' + i + '"]'); if (!card) return;
    const set = (k: string, v: string) => { const inp = card.querySelector<HTMLInputElement | HTMLSelectElement>('[data-k="' + k + '"]'); if (inp && (!inp.value || (k === 'category' && inp.value === f.catPre)) && v) { inp.value = v; inp.classList.add('filled'); f.splits[i][k] = v; return true; } return false; };
    if (s) {
      set('category', s.category);
      if (f.type === 'withdrawal') set('budget', s.budget_id);
      if (!card.querySelector<HTMLInputElement>('[data-k="description"]')!.value) set('description', s.description);
    }
    if (tagged && set('tags', tagged.tags.join(', '))) {
      const more = card.querySelector<HTMLDetailsElement>('.tx-more'); if (more) more.open = true;
    }
  } catch (e) { /* suggestions are optional */ }
}

/* ---------- Undo for deleting transactions ---------- */
const UNDO_MS = 10000;
// Hovering or focusing the bar pauses the countdown (someone reaching for Undo, or a keyboard user who Tabbed to it)
let undoArm: (() => void) | null = null;
{
  const box = el('undo');
  const hold = () => { if (S.undoCommit) { clearTimeout(S.undoT); box.classList.add('held'); } };
  const release = () => { if (S.undoCommit && undoArm && !box.matches(':hover, :focus-within')) { box.classList.remove('held'); undoArm(); } };
  box.addEventListener('pointerenter', hold); box.addEventListener('focusin', hold);
  box.addEventListener('pointerleave', release); box.addEventListener('focusout', () => setTimeout(release, 0));
}
function softDeleteTx(ids: string[]) {
  ids.forEach(id => S.pendingDel.add(id));
  const before = rowTops(el('view'));               // the rows below close the gap, gliding up
  document.querySelectorAll<HTMLElement>('#view tr[data-gid]').forEach(tr => { if (ids.includes(tr.dataset.gid!)) tr.remove(); });
  tidyDays();
  glideRows(el('view'), before);
  S.sel = new Set(); if (el('bulkbar')) el('bulkbar').hidden = true;
  const box = el('undo'); clearTimeout(S.undoT);
  let undone = false;
  const commit = async (leaving = false) => {
    if (box.contains(document.activeElement)) el('view').focus();      // focus must not fall back to the page's start when the bar goes
    box.hidden = true; box.classList.remove('held');
    if (undone) return;
    let failed = 0;
    await eachLimited(ids, 4, async id => { try { await api('/transactions/' + id, { method: 'DELETE', keepalive: leaving }); } catch (e) { failed++; } S.pendingDel.delete(id); });
    if (failed) toast(failed + ' couldn’t be deleted');
    if (['', 'transactions', 'account'].includes(parseHash().name)) route();
  };
  if (S.undoCommit) S.undoCommit();              // finish any earlier pending delete first
  S.undoCommit = (leaving?: boolean) => { clearTimeout(S.undoT); S.undoCommit = null; commit(leaving === true); };
  box.innerHTML = String(html`<span>${ids.length === 1 ? 'Transaction deleted' : ids.length + ' transactions deleted'}</span><button type="button">Undo</button><span class="bar"></span>`);
  box.hidden = false;
  box.querySelector('button')!.onclick = () => {
    undone = true; clearTimeout(S.undoT); S.undoCommit = null; box.classList.remove('held'); box.hidden = true; el('view').focus();
    ids.forEach(id => S.pendingDel.delete(id)); toast('Restored'); route();
  };
  undoArm = () => { clearTimeout(S.undoT); S.undoT = setTimeout(() => S.undoCommit && S.undoCommit(), UNDO_MS); };
  undoArm();
}
// Closing the tab, or an iPhone putting the app away, must not bring the row back: send the deletes now, with
// keepalive so the browser finishes them after the page is gone. (pagehide and a hidden page cover what
// beforeunload misses on iOS.)
const commitOnExit = () => { if (S.undoCommit) S.undoCommit(true); };
window.addEventListener('beforeunload', commitOnExit);
window.addEventListener('pagehide', commitOnExit);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') commitOnExit(); });

/* ---------- Rules: instant filter while typing ---------- */
function liveRuleFilter(q: string) {
  q = q.trim().toLowerCase();
  document.querySelectorAll<HTMLDetailsElement>('.rulegroup').forEach(g => {
    let shown = 0;
    g.querySelectorAll<HTMLElement>('td[data-text]').forEach(td => { const ok = !q || td.dataset.text!.includes(q); td.parentElement!.hidden = !ok; if (ok) shown++; });
    g.hidden = Boolean(q && !shown && !g.querySelector('summary')!.textContent.toLowerCase().includes(q));
    if (q && shown) g.open = true;
  });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  prefetch,
  afterPaint,
  replayIn,
  quickAdd,
  payeeFill,
  softDeleteTx,
  liveRuleFilter,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
