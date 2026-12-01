import { Html, html, htmlList, raw } from '../core/html';
import { getAll } from '../core/api';
import { absDiff, type ApiData, App, fmtD, fmtDate, fmtDay, isoDate, leadDays, money, money0, parseIso, type Period, shortMoney, todayIso, txHref, weekOrder } from '../core/base';
import { SERIES, normGroup, signed, type Group } from '../core/feed';
import { addDays, LS, daysBetween } from '../core/helpers';
import type { Account } from '../core/lists';
import { panelHead } from '../core/ui';
import { t } from '../core/spanish';

/* ---------- Shapes the charts share: smooth lines, donuts and progress rings ---------- */
// A smooth line through the points. Monotone (as d3's curveMonotoneX), so it never bulges past a peak or dips
// below a flat stretch the way a plain spline would.
export function smoothPath(pts: [number, number][]) {
  const n = pts.length, f = (v: number) => v.toFixed(1);
  if (n < 3) return pts.map((p, i) => (i ? 'L' : 'M') + f(p[0]) + ' ' + f(p[1])).join(' ');
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]), m = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (dx[i] || 1));
  const t = pts.map((_, i) => {
    if (i === 0) return m[0];
    if (i === n - 1) return m[n - 2];
    const a = m[i - 1], b = m[i];
    if (a * b <= 0) return 0;
    const p = (a * dx[i] + b * dx[i - 1]) / (dx[i - 1] + dx[i]);
    return Math.sign(a) * Math.min(Math.abs(a), Math.abs(b), Math.abs(p) / 2) * 2;
  });
  let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ' C' + f(pts[i][0] + h) + ' ' + f(pts[i][1] + t[i] * h) + ' ' + f(pts[i + 1][0] - h) + ' ' + f(pts[i + 1][1] - t[i + 1] * h) + ' ' + f(pts[i + 1][0]) + ' ' + f(pts[i + 1][1]);
  }
  return d;
}
export { SERIES };
export type Part = { name: string, v: number, color?: string, go?: string, detail?: string, key?: string };
// A ring split into parts, with something (the total) in the middle. Each slice is a dashed circle, so it can sweep
// in (see .anim in money.css): --at is when it starts, as a share of the sweep.
// go: where the total in the middle leads; each part's own go is where its slice does
export function donut(parts: Part[], middle: Html | string, label: string, go?: string) {
  return html`<div class="donut"><svg viewBox="0 0 120 120" role="img" aria-label="${label}"><circle class="base" cx="60" cy="60" r="48"/>${donutSegments(parts, 48)}</svg><div class="mid"${go ? html` data-go="${go}" title="See these transactions"` : ''}>${middle}</div></div>`;
}
function donutSegments(parts: Part[], radius: number) {
  const total = parts.reduce((s, p) => s + p.v, 0) || 1, gap = parts.length > 1 ? .9 : 0;
  let at = 0;
  return htmlList(parts.map((p, i) => {
    const len = Math.max(0, p.v / total * 100 - gap), off = at; at += p.v / total * 100;
    return html`<circle class="seg" cx="60" cy="60" r="${radius}" pathLength="100" stroke="${p.color || SERIES[i % SERIES.length]}" stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" style="--at:${(off / 100).toFixed(3)}" data-tip="${p.name + ' · ' + money0(p.v) + ' · ' + Math.round(p.v / total * 100) + '%'}${p.detail ? '\n' + p.detail : ''}" data-i="${i}"${p.key ? html` data-cat="${p.key}"` : ''}${p.go ? html` data-go="${p.go}"` : ''}></circle>`;
  }));
}
// A breakdown of a whole (spending by category, payees, income sources): a donut with the total in the middle, then
// a row for each part with its colour, a bar and its share. The biggest six get colours and their own slice; the rest
// are grey and share one slice. limit: rows listed (the others are summed into one); ring false: the rows only.
export type Share = { name: string, v: number, href?: string, sub?: Html | string, children?: { name: string, v: number }[] };
// go: where the total leads (all of it); a row's href is where its slice, name and bar lead; rest: where the grouped row does
export function shareChart(rows: Share[], middle: Html | string, label: string, o: { limit?: number, ring?: boolean, other?: string, go?: string, rest?: string } = {}) {
  rows = rows.filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  if (!rows.length) return '';
  const limit = o.limit || 6, total = rows.reduce((s, r) => s + r.v, 0), shown: (Share & { c: string })[] = rows.slice(0, limit).map((r, i) => ({ ...r, c: i < 6 ? SERIES[i] : 'var(--muted)' }));
  const rest = rows.slice(limit);
  if (rest.length === 1) shown.push({ ...rest[0], c: 'var(--muted)' });
  else if (rest.length) {
    const sums = new Map<string, number>(), untagged: { name: string, v: number }[] = [];
    for (const r of rest) for (const child of r.children || []) {
      if (child.name === r.name) untagged.push({ name: r.name, v: child.v });
      else sums.set(child.name, (sums.get(child.name) || 0) + child.v);
    }
    const ranked = [...sums].sort((a, b) => b[1] - a[1]), top = ranked.slice(0, 4), other = ranked.slice(4).reduce((s, x) => s + x[1], 0);
    const children = [...untagged, ...top.map(([name, v]) => ({ name, v })), ...(other > 0 ? [{ name: t('Other tags'), v: other }] : [])];
    shown.push({ name: o.other || t('Everything else'), v: rest.reduce((s, r) => s + r.v, 0), c: 'var(--muted)', sub: t('{count} more', { count: rest.length }), href: o.rest, children });
  }
  // Keep the category-name child: it represents the part of this category with no tags.
  const tagDetail = (r: Share) => (r.children || []).map(x => x.name + ' · ' + money0(x.v)).join('\n');
  const slices: Part[] = shown.slice(0, 6).map(r => ({ name: r.name, v: r.v, color: r.c, go: r.href, detail: tagDetail(r), key: r.name })), greyRows = shown.slice(6), grey = greyRows.reduce((s, r) => s + r.v, 0);
  const greyName = shown.length > 7 ? t('Everything else') : shown[6]?.name;
  if (grey) slices.push({ name: greyName!, v: grey, color: 'var(--muted)', go: shown.length > 7 ? o.rest : shown[6].href, detail: greyRows.map(tagDetail).filter(Boolean).join('\n'), key: greyName });
  const most = Math.max(1, ...shown.map(r => r.v));
  const list = html`<div class="parts">${htmlList(shown.map(r => html`<div class="part-wrap"><div class="part" data-cat="${r.name}"${r.href ? html` data-go="${r.href}"` : ''}${r.children && r.children.length ? html` data-tip="${r.name}\n${tagDetail(r)}"` : ''}><i style="background:${r.c}"></i><span class="name">${r.href ? html`<a href="${r.href}">${r.name}</a>` : r.name}${r.sub ? html`<span class="sub-s">${r.sub}</span>` : ''}</span><span class="track"><span class="fill" style="width:${(r.v / most * 100).toFixed(1)}%;background:${r.c}"></span></span><span class="num">${(r.v / total * 100).toFixed(0)}%</span></div></div>`))}</div>`;
  const children = shown.flatMap((r, i) => (r.children || []).filter(x => x.v > 0).map(x => ({ ...x, parent: i > 5 ? greyName! : r.name, color: r.c })));
  const inner = children.length ? nestedTagRing(children, total) : '';
  return o.ring === false ? list : html`<div class="share">${inner ? html`<div class="donut nested-donut"><svg viewBox="0 0 120 120" role="img" aria-label="${label}"><circle class="base" cx="60" cy="60" r="48"/>${donutSegments(slices, 48)}${inner}</svg><div class="mid"${o.go ? html` data-go="${o.go}" title="See these transactions"` : ''}>${middle}</div></div>` : donut(slices, middle, label, o.go)}${list}</div>`;
}
function nestedTagRing(children: ({ name: string, v: number, parent: string, color: string })[], total: number) {
  const gap = .9; let at = 0;
  return htmlList(children.map((x, i) => {
    const len = Math.max(0, x.v / total * 100 - gap), off = at; at += x.v / total * 100;
    const tip = x.name === x.parent ? x.parent + ' · ' + money0(x.v) + ' · ' + Math.round(x.v / total * 100) + '%' : x.parent + '\n' + x.name + ' · ' + money0(x.v) + ' · ' + Math.round(x.v / total * 100) + '%';
    return html`<circle class="seg tag-seg" cx="60" cy="60" r="48" pathLength="100" stroke="${x.color}" stroke-opacity="${i % 3 === 0 ? '.62' : i % 3 === 1 ? '.82' : '1'}" stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" style="--at:${(off / 100).toFixed(3)}" data-parent="${x.parent}" data-tip="${tip}"></circle>`;
  }));
}
// Tag amounts for the movements represented by category insight totals. Insights already net refunds and exclusions;
// reconciling raw movements here keeps each category's tag ring equal to the amount shown by its outer slice.
export async function categoryTagBreakdown(start: string, end: string, categories: { name: string, v: number }[]) {
  const groups = await getAll('/transactions', { start, end, type: 'withdrawal' }), totals = new Map<string, Map<string, number>>();
  for (const rawGroup of groups) for (const s of normGroup(rawGroup).splits) {
    if (s.type !== 'withdrawal') continue;
    const category = s.category || 'Uncategorized', tags = s.tags.length ? s.tags : [category], amount = Math.abs(s.amount) / tags.length;
    let sums = totals.get(category); if (!sums) totals.set(category, sums = new Map());
    for (const tag of tags) sums.set(tag, (sums.get(tag) || 0) + amount);
  }
  for (const category of categories) {
    let sums = totals.get(category.name); if (!sums) totals.set(category.name, sums = new Map());
    const actual = [...sums.values()].reduce((sum, value) => sum + value, 0);
    if (actual > category.v && actual > 0) for (const [tag, value] of sums) sums.set(tag, value * category.v / actual);
    else if (actual < category.v) sums.set(category.name, (sums.get(category.name) || 0) + category.v - actual);
  }
  return totals;
}
// A small trend line with a soft fill under it, stretched to its box (a number tile's picture)
export function miniLine(vals: number[], color: string, label: string) {
  const W = 300, H = 60, n = vals.length;
  let lo = Math.min(...vals), hi = Math.max(...vals); if (hi === lo) { hi += 1; lo -= 1; }
  const line = smoothPath(vals.map((v, i) => [W * i / Math.max(1, n - 1), 4 + (H - 8) * (1 - (v - lo) / (hi - lo))]));
  return html`<svg class="mini-line" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${label}"><path d="${line} L${W} ${H} L0 ${H} Z" fill="${color}" fill-opacity=".14"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}
// The real share used, for budgets that can pass 100%: whole numbers, "300%+" past 300 so a tiny budget with a big spend stays short
export const PCT_CAP = 300;
export function pctLabel(pct: number) { const p = Number.isFinite(pct) ? Math.max(0, pct) : 0; return p > PCT_CAP ? PCT_CAP + '%+' : Math.round(p) + '%'; }
// How much of the ring is the second lap: the share over 100%, at most one full extra lap
export function overLap(pct: number) { return Number.isFinite(pct) && pct > 100 ? Math.min(100, pct - 100) : 0; }
// How far along something is (a goal, a budget), as a ring with the percentage (or `mid`) in the middle. Past 100% the ring stays full and a
// thinner second lap shows the excess (one extra lap at most).
export function ring(pct: number, cls = '', sub = '', mid = '') {
  const p = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0)), o = overLap(pct), label = mid || pctLabel(pct);
  const lap = o > 0 ? html`<circle class="lap" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="${o.toFixed(2)} ${(100 - o).toFixed(2)}" style="--at:1"/>` : '';
  return html`<div class="ring ${cls}${o > 0 ? ' over' : ''}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="base" cx="60" cy="60" r="50"/><circle class="seg" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="${p.toFixed(2)} ${(100 - p).toFixed(2)}" style="--at:0"/>${lap}</svg><div class="mid"><strong class="num${label.length > 3 ? ' l' + Math.min(5, label.length) : ''}">${label}</strong>${sub ? html`<span>${sub}</span>` : ''}</div></div>`;
}

// Two amounts over time (earned and spent) as smooth lines, the first with a soft fill under it
export type LinePoint = { label: string, a: number, b: number, go?: string };     // go: what the point opens (see drill in polish.ts)
function niceMax(v: number) { const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
// The hover/tap strip around one point, a step wide but kept inside the plot (the first and last would stick out half a step)
const hitBox = (cx: number, step: number, lo: number, hi: number) => { const a = Math.max(lo, cx - step / 2), b = Math.min(hi, cx + step / 2); return raw(`x="${a.toFixed(1)}" width="${(b - a).toFixed(1)}"`); };
export function twoLines(pts: LinePoint[], names: [string, string], colors: [string, string], label: string, size?: { w: number, h: number }) {
  const W = size ? size.w : innerWidth < 600 ? 360 : 640, H = size ? size.h : innerWidth < 600 ? 220 : 280, pl = 46, pr = 8, pt = 10, pb = 26, n = pts.length, base = H - pb;
  const max = niceMax(Math.max(100, ...pts.flatMap(p => [p.a, p.b])) / 4) * 4;     // four even steps
  const x = (i: number) => pl + (W - pl - pr) * (n < 2 ? .5 : i / (n - 1)), y = (v: number) => pt + (base - pt) * (1 - v / max);
  const la = smoothPath(pts.map((p, i) => [x(i), y(p.a)])), lb = smoothPath(pts.map((p, i) => [x(i), y(p.b)]));
  const area = la + ' L' + x(n - 1).toFixed(1) + ' ' + base + ' L' + x(0).toFixed(1) + ' ' + base + ' Z';
  const grid = htmlList([0, 1, 2, 3, 4].map(k => { const v = max * k / 4, yy = y(v).toFixed(1); return html`<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text x="${pl - 8}" y="${(+yy + 4).toFixed(1)}" text-anchor="end" class="ax-amt">${shortMoney(v)}</text>`; }));
  const every = Math.max(1, Math.ceil(n / 6)), ticks = htmlList(pts.map((p, i) => (i % every || x(n - 1) - x(i) < 50) && i !== n - 1 ? '' : html`<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${p.label}</text>`));
  const hits = htmlList(pts.map((p, i) => html`<rect ${hitBox(x(i), (W - pl - pr) / Math.max(1, n - 1), pl, W - pr)} y="0" height="${base}" fill="transparent" data-tip="${p.label + '\n' + names[0] + ' ' + money0(p.a) + '\n' + names[1] + ' ' + money0(p.b)}"${p.go ? html` data-go="${p.go}"` : ''}/>`));
  return html`<svg class="lines" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><defs><linearGradient id="lg-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colors[0]}" stop-opacity=".32"/><stop offset="1" stop-color="${colors[0]}" stop-opacity="0"/></linearGradient></defs><g class="grid">${grid}</g><path class="area" d="${area}" fill="url(#lg-a)" style="color:${colors[0]}"/><path class="draw" pathLength="1" d="${la}" fill="none" stroke="${colors[0]}" stroke-width="2.6" stroke-linecap="round"/><path class="draw late" pathLength="1" d="${lb}" fill="none" stroke="${colors[1]}" stroke-width="2.2" stroke-linecap="round"/>${ticks}${hits}</svg><div class="legend"><span><i class="lg-ln" style="--c:${colors[0]};--w:2.6px"></i>${names[0]}</span><span><i class="lg-ln" style="--c:${colors[1]};--w:2.2px"></i>${names[1]}</span></div>`;
}

/* ---------- Spending pace: this month's running total against last month's, day by day ---------- */
// days: this month's spending on each day so far (index 0 = the 1st); before: last month's, every day of it
// dayGo: what a day opens (its purchases), for the days that have passed
export function paceChart(days: number[], before: number[], dim: number, label: [string, string], dayGo?: (d: number) => string) {
  const W = innerWidth < 600 ? 360 : 640, H = innerWidth < 600 ? 210 : 250, pl = 46, pr = 10, pt = 12, pb = 26, base = H - pb;
  const run = (v: number[]) => { let t = 0; return v.map(x => (t += x)); };
  const a = run(days), b = run(before), n = Math.max(dim, b.length);
  const max = niceMax(Math.max(100, ...a, ...b) / 4) * 4;
  const x = (i: number) => pl + (W - pl - pr) * (n < 2 ? .5 : i / (n - 1)), y = (v: number) => pt + (base - pt) * (1 - v / max);
  const la = a.length > 1 ? smoothPath(a.map((v, i) => [x(i), y(v)])) : '', lb = b.length > 1 ? smoothPath(b.map((v, i) => [x(i), y(v)])) : '';
  const area = la && la + ' L' + x(a.length - 1).toFixed(1) + ' ' + base + ' L' + x(0).toFixed(1) + ' ' + base + ' Z';
  const grid = htmlList([0, 1, 2, 3, 4].map(k => { const v = max * k / 4, yy = y(v).toFixed(1); return html`<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text x="${pl - 8}" y="${(+yy + 4).toFixed(1)}" text-anchor="end" class="ax-amt">${shortMoney(v)}</text>`; }));
  const ticks = htmlList([1, 8, 15, 22, n].filter((d, i, l) => d <= n && l.indexOf(d) === i).map(d => html`<text x="${x(d - 1).toFixed(1)}" y="${H - 6}" text-anchor="${d === 1 ? 'start' : d === n ? 'end' : 'middle'}">${d}</text>`));
  const i = a.length - 1, dot = i >= 0 ? html`<circle class="pace-dot" cx="${x(i).toFixed(1)}" cy="${y(a[i]).toFixed(1)}" r="4.5" fill="var(--accent)"/>` : '';
  const hits = htmlList([...Array(n)].map((_, d) => html`<rect ${hitBox(x(d), (W - pl - pr) / Math.max(1, n - 1), pl, W - pr)} y="0" height="${base}" fill="transparent" data-tip="${'Day ' + (d + 1) + (d < a.length ? '\n' + label[0] + ' ' + money0(a[d]) : '') + (d < b.length ? '\n' + label[1] + ' ' + money0(b[d]) : '')}"${dayGo && d < a.length ? html` data-go="${dayGo(d + 1)}"` : ''}/>`));
  return html`<svg class="lines" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending this month against last month"><defs><linearGradient id="lg-pace" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs><g class="grid">${grid}</g>${lb ? html`<path class="draw" pathLength="1" d="${lb}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="1" stroke-linecap="round" opacity=".7"/>` : ''}${area ? html`<path class="area" d="${area}" fill="url(#lg-pace)" style="color:var(--accent)"/>` : ''}${la ? html`<path class="draw late" pathLength="1" d="${la}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/>` : ''}${dot}${ticks}${hits}</svg><div class="legend"><span><i class="lg-ln" style="--c:var(--accent);--w:2.6px"></i>${label[0]}</span><span><i class="lg-ln" style="--c:var(--muted);--w:2px;--o:.7"></i>${label[1]}</span></div>`;
}

/* ---------- Bars: one value a month (the savings rate), below the line when negative ---------- */
// size: a narrower drawing for a small card (its text then stays readable when the card scales it down)
export function barChart(pts: { label: string, v: number | null, go?: string, part?: boolean }[], fmt: (v: number) => string, label: string, size?: { w: number, h: number }) {
  const W = size ? size.w : innerWidth < 600 ? 360 : 640, H = size ? size.h : 200, pt = 18, n = pts.length, vals = pts.map(p => p.v || 0);
  const hi = Math.max(0, ...vals), lo = Math.min(0, ...vals), rng = hi - lo || 1, pb = lo < 0 ? 42 : 26;     // room under a bar below zero for its amount
  const y = (v: number) => pt + (H - pb - pt) * (hi - v) / rng, zero = y(0), slot = W / n, bw = Math.min(38, slot * .5);
  const bars = htmlList(pts.map((p, i) => {
    const cx = slot * i + slot / 2, v = p.v, top = v == null ? zero : Math.min(y(v), zero), h = v == null ? 0 : Math.max(2, Math.abs(y(v) - zero));
    return html`<g data-tip="${p.label + ' · ' + (v == null ? 'no income' : fmt(v) + (p.part ? ' so far' : ''))}"${p.go ? html` data-go="${p.go}"` : ''}><rect x="${slot * i}" y="0" width="${slot}" height="${H}" fill="transparent"></rect>${v == null ? '' : html`<rect class="bar${v < 0 ? ' neg' : ''}${p.part ? ' part' : ''}" style="--j:${i};transform-origin:50% ${v < 0 ? '0' : '100'}%" x="${(cx - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(8, bw / 3).toFixed(1)}"></rect><text class="bv${p.part ? ' part' : ''}" x="${cx.toFixed(1)}" y="${(v < 0 ? top + h + 13 : top - 6).toFixed(1)}" text-anchor="middle">${fmt(v)}</text>`}<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${p.label}</text></g>`;
  }));
  return html`<svg class="barchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><line x1="0" x2="${W}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" stroke="var(--line)"/>${bars}</svg>`;
}

/* ---------- Pairs of bars: two amounts side by side in each slot (earned and spent by month, budgeted and spent) ---------- */
// Labels thin out so they never run into each other; every slot keeps its tip (full name and both amounts).
export function pairBars(pts: (LinePoint & { tip?: string })[], names: [string, string], colors: [string, string], label: string) {
  const W = innerWidth < 600 ? 360 : 640, H = innerWidth < 600 ? 220 : 260, pl = 46, pr = 4, pt = 10, pb = 26, n = pts.length, base = H - pb;
  const max = niceMax(Math.max(100, ...pts.flatMap(p => [p.a, p.b])) / 4) * 4, slot = (W - pl - pr) / Math.max(1, n), bw = Math.max(3, Math.min(26, slot * .32));
  const y = (v: number) => pt + (base - pt) * (1 - v / max), every = Math.max(1, Math.ceil(n / Math.floor((W - pl) / 58)));
  const grid = htmlList([0, 1, 2, 3, 4].map(k => { const v = max * k / 4, yy = y(v).toFixed(1); return html`<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text x="${pl - 8}" y="${(+yy + 4).toFixed(1)}" text-anchor="end" class="ax-amt">${shortMoney(v)}</text>`; }));
  const bars = htmlList(pts.map((p, i) => {
    const cx = pl + slot * i + slot / 2, gap = Math.min(3, bw / 4), bar = (v: number, x: number, c: string, j: number) => html`<rect class="bar" style="--j:${i}" x="${x.toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(v > 0 ? 1.5 : 0, base - y(v)).toFixed(1)}" rx="${Math.min(6, bw / 3).toFixed(1)}" fill="${c}"${j ? raw(' opacity=".85"') : ''}/>`;
    const lab = p.label.length > 10 ? p.label.slice(0, 9) + '…' : p.label;
    return html`<g data-tip="${(p.tip || p.label) + '\n' + names[0] + ' ' + money0(p.a) + '\n' + names[1] + ' ' + money0(p.b)}"${p.go ? html` data-go="${p.go}"` : ''}><rect x="${(pl + slot * i).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${base}" fill="transparent"/>${bar(p.a, cx - bw - gap, colors[0], 0)}${bar(p.b, cx + gap, colors[1], 1)}${i % every ? '' : html`<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${lab}</text>`}</g>`;
  }));
  return html`<svg class="lines pairbars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><g class="grid">${grid}</g><line x1="${pl}" x2="${W - pr}" y1="${base}" y2="${base}" stroke="var(--line)"/>${bars}</svg><div class="legend"><span><i style="background:${colors[0]}"></i>${names[0]}</span><span><i style="background:${colors[1]}"></i>${names[1]}</span></div>`;
}

/* ---------- Budget history: what a budget spent each month, against its amount ---------- */
// One bar a month (green within, amber near the alert level, red over), a dark tick where that month's amount was. Drawn at its
// own size and scaled evenly, so a narrow card shrinks it without squashing anything.
export type BudgetMonth = { label: string, short: string, spent: number, limit: number, go?: string };
export function budgetMonthsChart(pts: BudgetMonth[], alertPct: number, label: string) {
  const W = 360, H = 150, pl = 40, pr = 4, pt = 10, pb = 22, n = Math.max(1, pts.length), base = H - pb;
  const max = niceMax(Math.max(100, ...pts.flatMap(p => [p.spent, p.limit])) / 3) * 3, slot = (W - pl - pr) / n, bw = Math.max(4, Math.min(24, slot * .62));
  const y = (v: number) => pt + (base - pt) * (1 - v / max), every = n > 6 ? 2 : 1;
  const grid = htmlList([0, 1, 2, 3].map(k => { const v = max * k / 3, yy = y(v).toFixed(1); return html`<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text x="${pl - 6}" y="${(+yy + 4).toFixed(1)}" text-anchor="end" class="ax-amt">${shortMoney(v)}</text>`; }));
  const bars = htmlList(pts.map((p, i) => {
    const cx = pl + slot * i + slot / 2, last = i === n - 1, tone = !p.limit ? 'var(--muted)' : p.spent > p.limit ? 'var(--spend)' : p.spent >= p.limit * alertPct / 100 ? 'var(--warn)' : 'var(--good)';
    const tip = p.label + '\nSpent ' + money0(p.spent) + (p.limit ? '\nBudget ' + money0(p.limit) : '\nNo amount set');
    return html`<g data-tip="${tip}"${p.go ? html` data-go="${p.go}"` : ''}><rect x="${(pl + slot * i).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${base}" fill="transparent"/><rect class="bar" style="--j:${i}" x="${(cx - bw / 2).toFixed(1)}" y="${y(p.spent).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(p.spent > 0 ? 1.5 : 0, base - y(p.spent)).toFixed(1)}" rx="${Math.min(5, bw / 3).toFixed(1)}" fill="${tone}"${last ? '' : raw(' opacity=".72"')}/>${p.limit ? html`<line class="lim" x1="${(cx - bw / 2 - 3).toFixed(1)}" x2="${(cx + bw / 2 + 3).toFixed(1)}" y1="${y(p.limit).toFixed(1)}" y2="${y(p.limit).toFixed(1)}"/>` : ''}${i % every && !last ? '' : html`<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle"${last ? raw(' class="now"') : ''}>${p.short}</text>`}</g>`;
  }));
  return html`<svg class="lines bhist" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><g class="grid">${grid}</g><line x1="${pl}" x2="${W - pr}" y1="${base}" y2="${base}" stroke="var(--line)"/>${bars}</svg>`;
}

/* ---------- Budget pace: this month's running total against the usual one, the amount, and where it is heading ---------- */
// now: running total on each day so far (index 0 = the 1st); usual: the average running total of earlier months;
// limit: this month's amount (0 for none); ahead: the month-end total at the pace so far (0 for none)
export function budgetPaceChart(now: number[], usual: number[], limit: number, len: number, ahead: number, names: [string, string], label: string) {
  const W = 360, H = 170, pl = 40, pr = 8, pt = 12, pb = 24, base = H - pb, n = Math.max(2, len);
  const max = niceMax(Math.max(100, limit, ahead, ...now, ...usual) / 3) * 3;
  const x = (i: number) => pl + (W - pl - pr) * i / (n - 1), y = (v: number) => pt + (base - pt) * (1 - v / max);
  const line = (v: number[]) => v.length > 1 ? smoothPath(v.map((c, i) => [x(i), y(c)])) : '';
  const ln = line(now), lu = line(usual), i = now.length - 1;
  const grid = htmlList([0, 1, 2, 3].map(k => { const v = max * k / 3, yy = y(v).toFixed(1); return html`<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text x="${pl - 6}" y="${(+yy + 4).toFixed(1)}" text-anchor="end" class="ax-amt">${shortMoney(v)}</text>`; }));
  const ticks = htmlList([1, 8, 15, 22, n].filter((d, k, l) => d <= n && l.indexOf(d) === k).map(d => html`<text x="${x(d - 1).toFixed(1)}" y="${H - 6}" text-anchor="${d === 1 ? 'start' : d === n ? 'end' : 'middle'}">${d}</text>`));
  const hits = htmlList([...Array(n)].map((_, d) => html`<rect ${hitBox(x(d), (W - pl - pr) / (n - 1), pl, W - pr)} y="0" height="${base}" fill="transparent" data-tip="${'Day ' + (d + 1) + (d < now.length ? '\n' + names[0] + ' ' + money0(now[d]) : '') + (d < usual.length ? '\n' + names[1] + ' ' + money0(usual[d]) : '')}"/>`));
  return html`<svg class="lines bpace" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><g class="grid">${grid}</g>${limit ? html`<line class="lim" x1="${pl}" x2="${W - pr}" y1="${y(limit).toFixed(1)}" y2="${y(limit).toFixed(1)}"/>` : ''}${lu ? html`<path d="${lu}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" opacity=".8"/>` : ''}${ahead && i >= 0 ? html`<line class="ahead" x1="${x(i).toFixed(1)}" y1="${y(now[i]).toFixed(1)}" x2="${x(n - 1).toFixed(1)}" y2="${y(ahead).toFixed(1)}"/>` : ''}${ln ? html`<path d="${ln}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/>` : ''}${i >= 0 ? html`<circle cx="${x(i).toFixed(1)}" cy="${y(now[i]).toFixed(1)}" r="4.5" fill="var(--accent)"/>` : ''}${ticks}${hits}</svg>`;
}

/* ---------- Change bars: how much each part moved against before, out from a middle line (less to the left) ---------- */
export type Change = { name: string, now: number, prev: number, href?: string };
export function changeBars(rows: Change[], limit = 8) {
  const moved = rows.map(r => ({ ...r, d: r.now - r.prev })).filter(r => Math.abs(r.d) >= 1).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, limit);
  if (!moved.length) return '';
  const most = Math.max(...moved.map(r => Math.abs(r.d)));
  return html`<div class="chg">${htmlList(moved.map(r => html`<div class="chg-row" data-tip="${r.name + '\nNow ' + money0(r.now) + '\nBefore ' + money0(r.prev)}"${r.href ? html` data-go="${r.href}"` : ''}><span class="name">${r.href ? html`<a href="${r.href}">${r.name}</a>` : r.name}</span><span class="chg-bar"><i class="${r.d > 0 ? 'chg-up' : 'chg-dn'}" style="width:${(Math.abs(r.d) / most * 50).toFixed(1)}%"></i></span><span class="num ${r.d > 0 ? 'up' : 'down'}">${r.d > 0 ? '+' : '−'}${money0(Math.abs(r.d))}</span></div>`))}</div><div class="legend"><span><i style="background:var(--good)"></i>Less than before</span><span><i style="background:var(--spend)"></i>More than before</span></div>`;
}

/* ---------- Little bars in a row: one category's months, the last one (now) in the accent; tips name each month ---------- */
// gos: what each month's bar opens (that month's transactions)
export function sparkBars(vals: number[], max: number, tips?: string[], gos?: string[]) {
  const W = 84, H = 26, n = vals.length, gap = 3, bw = (W - gap * (n - 1)) / n;
  return html`<svg class="sbars" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none" aria-hidden="true">${htmlList(vals.map((v, i) => {
    const h = Math.max(v ? 2 : 1, H * v / (max || 1)), x = i * (bw + gap);
    const bar = html`<rect class="bar${i === n - 1 ? ' now' : ''}" style="--j:${i}" x="${x.toFixed(1)}" y="${(H - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2"></rect>`;
    // The whole column (gaps included) answers the pointer, so a short bar is as easy to hit as a tall one
    return tips ? html`<g data-tip="${tips[i]}"${gos && gos[i] ? html` data-go="${gos[i]}"` : ''}><rect x="${(x - gap / 2).toFixed(1)}" y="0" width="${(bw + gap).toFixed(1)}" height="${H}" fill="transparent"></rect>${bar}</g>` : bar;
  }))}</svg>`;
}

/* ---------- Sparklines: last 30 days of each account's balance ---------- */
async function balanceSparks(accounts: Account[]) {
  const start = addDays(todayIso(), -30), end = todayIso(), out: Record<string, number[]> = {};
  const gs = (await getAll('/transactions', { start, end, type: 'all' })).map(normGroup);     // one request for every account
  accounts.forEach(a => {
    const byDay: Record<string, number> = {}; gs.forEach(g => { const v = signed(g, a.id); if (v) { const d = String(g.date).slice(0, 10); byDay[d] = (byDay[d] || 0) + v; } });
    let bal = a.balance; const vals: number[] = [];
    for (let i = 0; i <= 30; i++) { const d = addDays(end, -i); vals.push(bal); bal -= byDay[d] || 0; }
    out[a.id] = vals.reverse();
  });
  return out;
}
function sparkline(vals: number[], owed: boolean) {
  const v = owed ? vals.map(x => Math.max(0, -x)) : vals, W = 64, H = 20;
  const lo = Math.min(...v), hi = Math.max(...v), rng = hi - lo || 1;
  const pts = v.map((y, i) => [(i / (v.length - 1)) * W, H - 2 - ((y - lo) / rng) * (H - 4)]);
  const up = v[v.length - 1] >= v[0], good = owed ? !up : up;
  const tip = (owed ? 'Owed ' : 'Balance ') + money0(v[0]) + ' → ' + money0(v[v.length - 1]) + ' over 30 days';
  return html`<svg class="spark ${hi === lo ? 'flat' : good ? 'good' : 'bad'}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" data-tip="${tip}" aria-hidden="true"><polyline points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/><circle cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1].toFixed(1)}" r="2"/></svg>`;
}

/* ---------- Activity grid: a year of days like GitHub's, weeks as columns, stronger colour = more spent ---------- */
export type AgDay = { iso: string, v: number, n: number, level: number };
const AG_WEEKS = 53;
// The days from the start of the period (at most the last 53 weeks of it, up to today), each with its level 0-4:
// quartiles of the days that had spending, so one huge day can't wash the rest out
export function activityDays(buys: { date: string, amount: number }[], start: string, end: string, today = todayIso(), weeks = AG_WEEKS) {
  const last = end > today ? today : end, by = new Map<string, { v: number, n: number }>();
  buys.forEach(b => { const d = b.date.slice(0, 10), x = by.get(d) || { v: 0, n: 0 }; x.v += b.amount; if (b.amount > 0) x.n++; by.set(d, x); });
  by.forEach(x => { if (x.v < 0) x.v = 0; });     // refunds came off the day's spending (never below nothing)
  if (last < start) return [] as AgDay[];
  const floor = addDays(last, -(weeks * 7 - 1)), first = start < floor ? floor : start;
  const vals = [...by.values()].map(x => x.v).filter(v => v > 0).sort((a, b) => a - b);
  const cut = [.25, .5, .75].map(q => vals.length ? vals[Math.min(vals.length - 1, Math.floor(q * vals.length))] : Infinity);
  const days: AgDay[] = [];
  for (let d = first, i = 0; d <= last && i < weeks * 7 + 7; d = addDays(d, 1), i++) {
    const x = by.get(d), v = x ? x.v : 0;
    days.push({ iso: d, v, n: x ? x.n : 0, level: v > 0 ? 1 + cut.filter(c => v >= c).length : 0 });
  }
  return days;
}
// One small cell size for every range, so the grid is always the same height (7 rows) and only its width follows the range
export const activityCell = (_weeks: number) => 14;
export const ACTIVITY_RANGES: Record<string, string> = { '1m': '1M', '3m': '3M', '6m': '6M', year: 'This year', all: 'All' };
// The days an Overview range covers, up to today: 1m/3m/6m back from today, the year so far, or everything from the first purchase
export function activityRange(key: string, today: string, first: string) {
  const back = (n: number) => { const d = parseIso(today); d.setMonth(d.getMonth() - n); return addDays(isoDate(d), 1); };
  const start = key === '1m' ? back(1) : key === '3m' ? back(3) : key === '6m' ? back(6) : key === 'all' ? (first || today) : today.slice(0, 4) + '-01-01';
  return { start, end: today };
}
export function activityPanel(buys: { date: string, amount: number }[], start: string, end: string, tile?: { range: string, weeks?: number }) {
  const days = activityDays(buys, start, end, todayIso(), tile ? 2000 : AG_WEEKS);
  if (!days.length || !buys.length) return tile ? html`<section class="panel chart ag-card" aria-label="Activity"><p class="ag-none">No spending in this range.</p></section>` : '';
  const lead = leadDays(parseIso(days[0].iso));    // blank cells before the first day, so each row is one weekday
  const t = todayIso();
  let cells: Html | string = '';
  for (let i = 0; i < lead; i++) cells = html`${cells}<span class="ag-c pad"></span>`;
  days.forEach(d => {
    const tip = fmtD(d.iso, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + (d.v ? ' · ' + money(d.v) + ' · ' + d.n + ' purchase' + (d.n === 1 ? '' : 's') : ' · nothing spent');
    cells = html`${cells}<span class="ag-c l${d.level}${d.iso === t ? ' today' : ''}" data-tip="${tip}"${d.v ? html` data-go="${txHref({ type: 'withdrawal' }, { start: d.iso, end: d.iso })}"` : ''}></span>`;
  });
  // A month label over the column where each month's first week begins
  const cols = Math.ceil((lead + days.length) / 7);
  // The year goes on the first label and on every January, so a long range is never ambiguous
  const marks: { col: number, iso: string }[] = [];
  let prev = '';
  days.forEach((d, i) => {
    const m = d.iso.slice(0, 7), col = Math.floor((lead + i) / 7) + 1;
    if (m !== prev && (d.iso.slice(8) <= '07' || i === 0) && col <= cols - 1) marks.push({ col, iso: d.iso });
    prev = m;
  });
  // A partial first month too close to the next label would overlap it: drop it
  if (marks.length > 1 && marks[1].col - marks[0].col < 4) marks.shift();
  let months: Html | string = '';
  marks.forEach((k, i) => {
    const yr = i === 0 || k.iso.slice(5, 7) === '01';
    months = html`${months}<span style="grid-column:${k.col} / span 3">${fmtD(k.iso, yr ? { month: 'short', year: 'numeric' } : { month: 'short' })}</span>`;
  });
  // The same figures as a table (month by month), for screen readers and keyboards
  const byMonth = new Map<string, { v: number, n: number, d: number }>();
  days.forEach(d => { const m = d.iso.slice(0, 7), x = byMonth.get(m) || { v: 0, n: 0, d: 0 }; x.v += d.v; x.n += d.n; if (d.v) x.d++; byMonth.set(m, x); });
  const active = days.filter(d => d.v).length, top = days.reduce<AgDay | null>((b, d) => !b || d.v > b.v ? d : b, null);
  const priv = !!LS.get('privacy', false);
  const summary = active + ' of ' + days.length + ' days with spending' + (top && top.v ? '; the biggest was ' + fmtDate(top.iso) + (priv ? '' : ' at ' + money0(top.v)) : '');
  const rows = htmlList([...byMonth].map(([m, x]) => html`<tr><td><a href="${txHref({ type: 'withdrawal' }, { start: m + '-01', end: days.filter(d => d.iso.startsWith(m)).pop()!.iso })}">${fmtD(m + '-01', { month: 'long', year: 'numeric' })}</a></td><td class="num">${x.d}</td><td class="num">${x.n}</td><td class="num">${money0(x.v)}</td></tr>`));
  return html`<section class="panel chart ag-card" aria-label="Activity"><div class="ag-scroll"><div class="ag-wrap" style="--agm:${activityCell(cols)}px"><div class="ag-months" aria-hidden="true">${months}</div><div class="ag-grid" role="img" aria-label="Spending each day, stronger colour means more spent: ${summary}">${cells}</div></div></div><div class="sr-only"><p>${summary}</p><table class="tbl"><caption>Spending by month</caption><thead><tr><th scope="col">Month</th><th scope="col">Days</th><th scope="col">Purchases</th><th scope="col">Spent</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

/* ---------- Daily spending heatmap ---------- */
function heatmapPanel(cur: Period, groups: Group[]) {
  const by: Record<string, number> = {}, cnt: Record<string, number> = {};
  groups.forEach(g => { const d = String(g.date).slice(0, 10); by[d] = (by[d] || 0) + g.total; if (g.total > 0) cnt[d] = (cnt[d] || 0) + 1; });     // a refund (negative) comes off the day, it isn't a purchase
  for (const d of Object.keys(by)) if (by[d] <= 0) delete by[d];
  const dim = daysBetween(cur.start, cur.end) + 1, lead = leadDays(parseIso(cur.start)), t = todayIso();      // the month's own days: it can start on any day
  const max = Math.max(1, ...Object.values(by)), days = Object.keys(by).length;
  let cells: Html | string = '';
  for (let i = 0; i < lead; i++) cells = html`${cells}<span class="hm-cell pad"></span>`;
  for (let i = 0; i < dim; i++) {
    const iso = addDays(cur.start, i), d = +iso.slice(8, 10), v = by[iso] || 0, fut = iso > t;
    const pct = v ? Math.round(18 + 82 * Math.sqrt(v / max)) : 0;
    const priv = !!LS.get('privacy', false);
    cells = html`${cells}<button type="button" class="hm-cell${fut ? ' fut' : ''}${iso === t ? ' today' : ''}"${v ? html` style="--p:${pct}%"` : ''} data-tip="${fmtDay(iso) + (v ? ' · ' + (priv ? 'hidden' : money(v)) + ' · ' + cnt[iso] + ' purchase' + (cnt[iso] === 1 ? '' : 's') : fut ? '' : ' · nothing spent')}"${v ? html` data-go="${txHref({ type: 'withdrawal' }, { start: iso, end: iso })}"` : ' disabled'}><span>${d}</span></button>`;
  }
  // Every month gets six week rows, so the calendar (and the card) is the same height whichever month it shows
  for (let i = lead + dim; i < 42; i++) cells = html`${cells}<span class="hm-cell pad"></span>`;
  const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  const passed = t >= cur.start && t <= cur.end ? daysBetween(cur.start, t) + 1 : t < cur.start ? 0 : dim, free = Math.max(0, passed - days);
  return html`<section class="panel">${panelHead('Daily spending', 'Stronger colour means more spent · tap a day to see it')}<div class="hm"><div class="hm-dow">${htmlList(weekOrder(['S', 'M', 'T', 'W', 'T', 'F', 'S']).map(x => html`<span>${x}</span>`))}</div><div class="hm-grid">${cells}</div></div><div class="hm-foot"><span>${top ? html`Biggest day: <strong class="num">${money0(top[1])}</strong> on ${fmtDay(top[0])}` : 'No spending yet'}</span><span>${free} no-spend day${free === 1 ? '' : 's'}</span></div></section>`;
}

/* ---------- Money flow (income → spending categories + kept) ---------- */
// The chart is laid out at the width it is shown at (one SVG unit = one pixel), so the labels keep their real
// font size and spacing instead of being scaled up on a wide screen or down on a phone. On a narrow card (a phone)
// the bars sit at the edges and the labels go inside, over the bands, so the chart gets the card's whole width.
type FlowNode = { name: string, v: number, id?: string, kind?: string };
type LaidNode = FlowNode & { h: number, slot: number, x: number, y: number, ly: number };
type Flow = { left: FlowNode[], right: FlowNode[], inc: number, spend: number };
function sankeyPanel(sources: ApiData[], income: number, cats: { name: string, amt: number, id?: string }[], cur: Period) {
  let left: FlowNode[] = sources.map(x => ({ name: x.name, v: absDiff(x), id: x.id ? String(x.id) : undefined })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  if (!left.length && income > 0) left = [{ name: 'Income', v: income }];
  if (left.length > 4) { const rest = left.slice(3); left = left.slice(0, 3); left.push({ name: rest.length + ' other sources', v: rest.reduce((s, x) => s + x.v, 0) }); }
  let right: FlowNode[] = cats.map(c => ({ name: c.name, v: c.amt, id: c.id })).sort((a, b) => b.v - a.v);
  if (right.length > 7) { const rest = right.slice(6); right = right.slice(0, 6); right.push({ name: rest.length + ' other categories', v: rest.reduce((s, x) => s + x.v, 0) }); }
  const inc = left.reduce((s, x) => s + x.v, 0), spend = right.reduce((s, x) => s + x.v, 0);
  if (!inc && !spend) return '';
  left.forEach(x => { x.kind = 'in'; });
  right.forEach(x => { x.kind = 'out'; });
  if (spend > inc) left.push({ name: 'From savings', v: spend - inc, kind: 'save' });
  if (inc > spend) right.push({ name: 'Kept', v: inc - spend, kind: 'kept' });
  const d: Flow = { left, right, inc, spend };
  return html`<section class="panel chart sankey" data-sk="${JSON.stringify(d)}">${panelHead('Money flow', html`Where ${cur.all ? 'all your' : cur.label + '’s'} income went · ${matchMedia?.('(hover: none)').matches ? 'tap a band to see its transactions' : 'hover a band for details'}`)}<div class="sk-box">${skFirst(d)}</div>${skTable(d)}</section>`;
}
// The same figures as a table, for keyboard and screen-reader users (and anyone who prefers numbers): a native <details>
function skTable(d: Flow) {
  const rows = (nodes: FlowNode[], total: number) => htmlList(nodes.map(n => html`<tr><td>${n.name}</td><td class="num">${money0(n.v)}</td><td class="num">${total ? Math.round(n.v / total * 100) + '%' : ''}</td></tr>`));
  return html`<details class="sk-table"><summary>Show as table</summary><table class="tbl"><thead><tr><th scope="col">Income</th><th scope="col">Amount</th><th scope="col">Share</th></tr></thead><tbody>${rows(d.left, d.left.reduce((t, x) => t + x.v, 0))}</tbody><thead><tr><th scope="col">Spending</th><th scope="col">Amount</th><th scope="col">Share</th></tr></thead><tbody>${rows(d.right, d.right.reduce((t, x) => t + x.v, 0))}</tbody></table></details>`;
}
// Shorten a label with … until it fits in px at the chart's label font
let skCtx: CanvasRenderingContext2D | null = null;
function fitText(t: string, px: number, weight = 500) {
  if (!skCtx) skCtx = document.createElement('canvas').getContext('2d')!;
  skCtx.font = weight + ' 12.5px ' + getComputedStyle(document.body).fontFamily;
  if (skCtx.measureText(t).width <= px) return t;
  let n = t.length;
  while (n > 1 && skCtx.measureText(t.slice(0, n).trimEnd() + '…').width > px) n--;
  return t.slice(0, n).trimEnd() + '…';
}
// The first drawing of a Money flow chart. Another month of the same page draws it at the size the one on screen was
// fitted to (fitSankey), so it doesn't get drawn a second time, a moment later, halfway through changing into place
function skFirst(d: Flow) {
  const on = document.querySelector<SVGSVGElement>('#view .sankey svg[data-w]'), w = on ? Number(on.dataset.w) : 0, h = on ? Number(on.dataset.h || 0) : 0;
  if (w > 0) return h > 0 ? sankeySvg(d, w, h) : sankeySvg(d, w, 0, on!.closest('.cards.bento') ? SK_ROWS : 0);
  return sankeySvg(d, innerWidth < 900 ? innerWidth - 72 : 900);
}
// The most rows a side can have: six categories, one for the rest, and Kept (sankeyPanel caps them)
const SK_ROWS = 8;
// minRows: lay the chart out as if it had at least this many rows, so a bento card is as tall in a month with
// three categories as in one with eight
function sankeySvg(d: Flow, W: number, fill = 0, minRows = 0) {
  const { inc, spend } = d;
  // Copies, so laying the nodes out leaves the chart's data as it was
  const left = d.left.map(n => ({ ...n }) as LaidNode), right = d.right.map(n => ({ ...n }) as LaidNode);
  W = Math.max(280, Math.round(W));
  // On a very wide card the bands would stretch thin, so the chart keeps to 1100px in the middle of it
  const CW = Math.min(W, 1100), ox = (W - CW) / 2;
  const total = Math.max(inc, spend), narrow = CW < 560, rows = Math.max(left.length, right.length);
  const NW = 12, GAP = 10, LINE = 34, PAD = 7, LW = narrow ? 0 : Math.min(230, Math.max(160, Math.round(CW * .2)));
  const H0 = Math.max(220, (LINE + 8) * Math.max(rows, minRows) + 24, Math.round(fill));     // fill: the height a bento card has for it
  // Each side node gets at least a label's height of room, so its label can sit right beside it. When small nodes'
  // labels would push a side past the chart's height, the bands get thinner rather than the chart taller.
  const need = (ns: LaidNode[], k: number) => ns.reduce((s, n) => s + Math.max(Math.max(2, n.v * k) + GAP, LINE), 0) - GAP;
  const over = (k: number) => Math.max(need(left, k), need(right, k)) > H0 - 20;
  let k = (H0 - 20 - GAP * (rows - 1)) / total;
  if (over(k) && !over(0)) { let lo = 0, hi = k; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (over(m)) hi = m; else lo = m; } k = lo; }
  left.concat(right).forEach(n => { n.h = Math.max(2, n.v * k); n.slot = Math.max(n.h + GAP, LINE); });
  const tall = (nodes: LaidNode[]) => nodes.reduce((s, n) => s + n.slot, 0) - GAP;
  const H = Math.max(H0, Math.ceil(Math.max(tall(left), tall(right))) + 20);
  const stack = (nodes: LaidNode[], x: number) => { let y = (H - tall(nodes)) / 2; nodes.forEach(n => { n.x = x; n.y = y + (n.slot - GAP - n.h) / 2; y += n.slot; }); };
  const xl = ox + LW, xm = W / 2 - NW / 2, xr = ox + CW - LW - NW;
  stack(left, xl); stack(right, xr);
  const mh = total * k, my = (H - mh) / 2;
  const col = (n: LaidNode) => ({ in: 'var(--income)', save: 'var(--warn)', out: 'var(--spend)', kept: 'var(--good)' } as Record<string, string>)[n.kind!];
  const band = (x0: number, y0: number, x1: number, y1: number, h: number) => { const c = (x0 + x1) / 2; return 'M' + x0 + ',' + y0 + 'C' + c + ',' + y0 + ' ' + c + ',' + y1 + ' ' + x1 + ',' + y1 + 'L' + x1 + ',' + (y1 + h) + 'C' + c + ',' + (y1 + h) + ' ' + c + ',' + (y0 + h) + ' ' + x0 + ',' + (y0 + h) + 'Z'; };
  let links: Html | string = '', nodes: Html | string = '', my1 = my, my2 = my;
  const share = (n: LaidNode, of: number) => of ? ' (' + Math.round(n.v / of * 100) + '%)' : '';
  // Where a band (and its bar) goes when clicked: an income source opens its account, a category its transactions,
  // the grouped rows the month's Income or Expenses list, and Kept / From savings the accounts the money sits in
  const href = (n: LaidNode) => n.kind === 'in' ? (n.id ? '#/account/' + n.id : '#/transactions?type=deposit')
    : n.kind === 'out' ? (n.id ? '#/transactions?category=' + n.id : '#/transactions?type=withdrawal') : '#/accounts';
  const tip = (n: LaidNode) => n.kind === 'in' ? n.name + ' → ' + money0(n.v) + share(n, total)
    : n.name + ' · ' + money0(n.v) + share(n, n.kind === 'kept' ? inc : spend) + (n.kind === 'kept' ? ' of income' : ' of spending');
  const act = (n: LaidNode) => html` data-tip="${tip(n)}" data-onclick="App.go('${href(n)}')"`;
  // Each part is named for what it stands for, so another month's chart changes part by part (core/morph.ts)
  const mk = (part: string, n: LaidNode) => part + ':' + n.kind + ':' + n.name;
  left.forEach(n => { links = html`${links}<path class="lk" data-mk="${mk('l', n)}" d="${band(xl + NW, n.y, xm, my1, n.h)}" fill="${col(n)}"${act(n)}/>`; my1 += n.h; });
  right.forEach(n => { links = html`${links}<path class="lk" data-mk="${mk('l', n)}" d="${band(xm + NW, my2, xr, n.y, n.h)}" fill="${col(n)}"${act(n)}/>`; my2 += n.h; });
  // Room for a label: beside the chart on a wide card; inside, between its bar and the middle one, on a narrow one
  const room = narrow ? xm - (xl + NW) - 2 * PAD : LW - 14;
  const label = (n: LaidNode, anchor: string, x: number, nm = fitText(n.name, room, narrow ? 600 : 500)) => html`<text data-mk="${mk('t', n)}" x="${x}" y="${n.ly - 2}" text-anchor="${anchor}" class="sk-name">${nm !== n.name ? html`<title>${n.name}</title>` : ''}${nm}</text><text data-mk="${mk('a', n)}" x="${x}" y="${n.ly + 12}" text-anchor="${anchor}" class="sk-amt amtx">${money0(n.v)}</text>`;
  // Keep two-line labels apart and inside the chart: centre each on its node, push it below the one above,
  // pull any that run off the bottom back up, then make sure the first one still clears the top edge
  const TOP = 14, BOT = H - 18;
  const spread = (col2: LaidNode[]) => {
    let prev = -Infinity; col2.forEach(n => { n.ly = Math.max(n.y + n.h / 2, prev + LINE, TOP); prev = n.ly; });
    let next = Infinity; [...col2].reverse().forEach(n => { n.ly = Math.min(n.ly, next - LINE, BOT); next = n.ly; });
    prev = -Infinity; col2.forEach(n => { n.ly = Math.max(n.ly, prev + LINE, TOP); prev = n.ly; });
  };
  spread(left); spread(right);
  let labels: Html | string = '';
  left.forEach(n => { nodes = html`${nodes}<rect class="sk-node" data-mk="${mk('n', n)}" x="${n.x}" y="${n.y}" width="${NW}" height="${n.h}" rx="3" fill="${col(n)}"${act(n)}/>`; labels = html`${labels}${narrow ? label(n, 'start', xl + NW + PAD) : label(n, 'end', xl - 8)}`; });
  right.forEach(n => { nodes = html`${nodes}<rect class="sk-node" data-mk="${mk('n', n)}" x="${n.x}" y="${n.y}" width="${NW}" height="${n.h}" rx="3" fill="${col(n)}"${act(n)}/>`; labels = html`${labels}${narrow ? label(n, 'end', xr - PAD) : label(n, 'start', xr + NW + 8)}`; });
  nodes = html`${nodes}<rect data-mk="mid" x="${xm}" y="${my}" width="${NW}" height="${mh}" rx="3" fill="var(--text)" opacity=".75"/>`;
  return html`<svg viewBox="0 0 ${W} ${H}" data-w="${W}" data-h="${Math.round(fill)}" class="${narrow ? 'sk-in' : ''}" role="img" aria-label="Income flowing into spending categories">${links}${nodes}${labels}</svg>`;
}
// Redraw each money-flow chart at the width its card actually has, now and whenever the card changes size
const skSeen = new WeakSet();
const skObs = 'ResizeObserver' in window ? new ResizeObserver(es => es.forEach(e => fitSankey1(e.target as HTMLElement))) : null;
// In a bento card the chart also grows to the card's height: its box keeps the chart's own height as a minimum (so the
// chart never makes its row taller than it needs) and the chart is redrawn to fill whatever the row gives it.
function fitSankey1(sec: HTMLElement) {
  const svg = sec.querySelector('svg'), box = sec.querySelector<HTMLElement>('.sk-box'), w = Math.round(sec.clientWidth - parseFloat(getComputedStyle(sec).paddingLeft) - parseFloat(getComputedStyle(sec).paddingRight));
  if (!svg || !box || !sec.isConnected || w <= 0) return;
  try {
    const tall = !!sec.closest('.cards.bento');
    const d = JSON.parse(sec.dataset.sk!), own = sankeySvg(d, w, 0, tall ? SK_ROWS : 0), ownH = Number(/viewBox="0 0 \d+ (\d+)"/.exec(String(own))![1]);
    if (tall) box.style.setProperty('--sk-h', ownH + 'px');
    const h = tall ? Math.round(box.clientHeight) : 0, fill = h > ownH + 4 ? h : 0;
    if (Math.abs(w - Number(svg.dataset.w)) < 2 && Math.abs(fill - Number(svg.dataset.h || 0)) < 2) return;
    svg.outerHTML = String(fill ? sankeySvg(d, w, fill) : own);
  } catch (e) { /* keep the chart as drawn */ }
}
export function fitSankey() {
  document.querySelectorAll<HTMLElement>('#view .sankey[data-sk]').forEach(sec => {
    fitSankey1(sec);
    if (skObs && !skSeen.has(sec)) { skSeen.add(sec); skObs.observe(sec); }
  });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  balanceSparks,
  sparkline,
  heatmapPanel,
  sankeyPanel,
  fitSankey,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
