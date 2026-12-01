import { type Html, html, htmlList } from '../core/html';
import { t } from '../core/spanish';
import { api, getAll, sleep } from '../core/api';
import { paceForecast } from '../features/projections';
import { monthEnd } from '../features/predict';
import { ALL_START, App, S, absDiff, arr, el, fmtDate, fmtDay, isoDate, money, money0, monthRange, noneHref, nowMonth, num, sumDiff, todayIso, txHref, type ApiData, type Period, viewPeriod, viewYM, spentSum } from '../core/base';
import { head, monthNav } from '../core/dom';
import { acctAmt, normGroup, rankCats, txRows } from '../core/feed';
import { addDays, budgetAlert, daysBetween } from '../core/helpers';
import { type Account, isAsset, isCard, isLiab, lists } from '../core/lists';
import { FX } from '../core/fx';
import { VIEWS, quiet } from '../core/router';
import { type Unusual, loadUnusual } from '../features/unusual';
import { gettingStarted } from '../features/started';
import { SC_KEYS, SC_TILES, loadScore, scorecardOn, scorecardTile, scoreTile } from './scorecard';
import type { Score } from '../features/scorecard';
import { type Buy, HABIT_DAYS, habitStats, habitsHiddenToday, habitsOn, habitsPanel } from '../features/habits';
import { DASH_NAMES, tileOn, tileOpt } from '../features/dashboard';
import { activityPanel, activityRange, barChart, categoryTagBreakdown, paceChart, pctLabel, ring, shareChart, sparkBars, twoLines } from '../features/charts';
import { type NetWorthPoint, nwGear, nwLine, nwOptsForm, nwWords } from '../features/networth';
import { bindSwipe } from '../features/phone';
import { drafts } from '../features/txform';
import { billAmount, billDueDates, billSettled, billsFrom, subCharges } from './bills';
import { groupBills } from '../features/billparts';
import { auditSubs } from '../features/subaudit';
import { subAuditTile } from '../features/subauditview';
import { fcHorizon } from './forecast';
import { type BudgetLimit, budgetLimits, budgetPace } from './budgets';
import { loanHistory, monthlyRate } from './loans';
import { type Piggy, normPiggy, paceBits } from './piggy';
import { INVEST_RE } from '../features/moneyhealth';
import { budgetsLessRefunds, insight, lessRefundTx, refundsIn } from '../features/refunds';
import { panelHead, emptyNote } from '../core/ui';

/* ================= Overview ================= */
type CatRow = { name: string, id?: string, amt: number, prev: number };
type CashMonth = { label: string, income: number, spend: number, go?: string, start?: string, end?: string };
// Averages leave out a month that hasn't finished (it would pull them down); all of them if none has
export const fullMonths = (trend: CashMonth[]) => { const t = todayIso(), done = trend.filter(m => !m.end || m.end < t); return done.length ? done : trend; };
VIEWS[''] = async (r, paint) => {
  const L = await lists();
  const cur = viewPeriod(r), all = !!cur.all, [vy, vm] = viewYM(r), prev = monthRange(vy, vm - 1);
  // The cash-flow chart's months (six unless its settings say otherwise), up to today in All time
  const nMonths = tileOpt('cashflow', 'months');
  const [ny, nm] = nowMonth(), months = [...Array(nMonths)].map((_, i) => all ? monthRange(ny, nm - nMonths + 1 + i) : monthRange(vy, vm - nMonths + 1 + i));
  const p = (x: Period) => ({ start: x.start, end: x.end });
  // While this month is under way, Spent compares it with last month up to the same day (like the insights);
  // a month that's over is compared with the whole of the one before
  const t0 = todayIso(), soFar = !all && cur.start <= t0 && t0 <= cur.end ? samePoint(cur, prev, t0) : null;
  const future = !all && (vy > ny || (vy === ny && vm > nm));
  const monthOnly = future || all;   // cards that only make sense for one month (insights, the day heatmap)
  const uncatQ = 'has_no_category:true transaction_type:withdrawal date_after:' + cur.start + ' date_before:' + cur.end;
  const actRange = String(tileOpt('activity', 'range') || 'year'), own = L.accounts.filter(a => a.active);
  const cards = own.filter(isCard), loans = own.filter(isLiab);
  // What the balance tiles list, by their settings: closed (inactive) accounts, zero balances, paid-off debts
  const shown = (k: string, test: (a: Account) => boolean, settled: (a: Account) => boolean) => L.accounts.filter(a => test(a) && (a.active || tileOpt(k, 'closed')) && (tileOpt(k, k === 'cash' ? 'zero' : 'paidOff') || !settled(a)));
  const cashShown = shown('cash', a => isAsset(a) && !isCard(a), a => !a.balance && !a.unconv);
  const cardsShown = shown('cards', isCard, a => (a.nat || a).balance >= 0), loansShown = shown('loans', isLiab, l => !(l.nat || l).debt);
  // Everything is requested at once (the main numbers first, so they reach Firefly first). The page is drawn
  // as soon as those are in; the slower cards show placeholders and fill in when their data arrives.
  // Refunds come off spending (see refunds.ts): fetched once for the chart's months, and the other ranges use those when they fit
  const span = { start: months[0].start, end: months[months.length - 1].end }, monthsRs = refundsIn(span.start, span.end);
  const rsFor = (x: { start: string, end: string }) => x.start >= span.start && x.end <= span.end ? monthsRs : undefined;
  const coreP = Promise.all([
    api('/summary/basic', { params: p(cur) }).catch(() => ({})),
    insight('/insight/expense/category', p(cur), rsFor(cur)), all ? [] : insight('/insight/expense/category', p(prev), rsFor(prev)),
    insight('/insight/expense/no-category', p(cur), rsFor(cur)).catch(() => []), all ? [] : insight('/insight/expense/no-category', p(prev), rsFor(prev)).catch(() => []),
    Promise.all(months.map(mo => Promise.all([insight('/insight/income/total', p(mo), monthsRs), insight('/insight/expense/total', p(mo), monthsRs)])
      .then(([i, e]) => ({ label: mo.short, income: sumDiff(i), spend: sumDiff(e), go: 'month:' + mo.y + ':' + mo.m, start: mo.start, end: mo.end })))),
    api('/transactions', { params: { limit: tileOpt('recent', 'count'), page: 1 } }),
    Promise.all([api('/budgets', { params: p(cur) }), rsFor(cur) || refundsIn(cur.start, cur.end)]).then(([b, rs]) => budgetsLessRefunds(arr(b), rs)), all ? {} : budgetLimits(cur, L),
    // From the 1st, so bills still unpaid from earlier this month show as overdue; as far ahead as the safe-to-spend card looks, so it's the same request
    getAll('/bills', { start: billsFrom(t0), end: addDays(t0, Math.max(45, fcHorizon())) }),
    future ? null : api('/search/transactions', { params: { query: uncatQ, search: uncatQ, limit: 1, page: 1 } }).catch(() => null),
    all ? Promise.all([insight('/insight/income/total', p(cur), rsFor(cur)), insight('/insight/expense/total', p(cur), rsFor(cur))])
      .then(([i, e]) => ({ income: sumDiff(i), spend: sumDiff(e) })) : null,
    soFar ? insight('/insight/expense/total', soFar, rsFor(soFar)).then(sumDiff).catch(() => null) : null,
  ]);
  // Only what the cards on the page need: a card that's off (Customize → Add cards) costs no requests
  const on = (...ks: string[]) => ks.some(tileOn), none = Promise.resolve([] as any);
  const slowP = Promise.all([on('loans') ? loanHistory(loansShown).catch(() => ({})) : {}, on('safe') ? App.safeCard() : '',
    coreP.then(c => App.insightCards({ cur, future: monthOnly, budgets: arr(c[7]), limits: c[8], cards, trend: c[5], max: 3 })).catch(() => ''),
    on('cash', 'cards') ? App.balanceSparks([...cashShown, ...cardsShown]).catch(() => ({})) : {},
    monthOnly || !on('heatmap', 'pace') ? none : Promise.all([getAll('/transactions', { start: cur.start, end: cur.end, type: 'withdrawal' }).catch(() => []), rsFor(cur) || refundsIn(cur.start, cur.end)]).then(([tx, rs]) => lessRefundTx(tx, rs)),
    on('flow', 'income') ? insight('/insight/income/revenue', p(cur), rsFor(cur)).catch(() => []) : none,
    on('payees') ? insight('/insight/expense/expense', p(cur), rsFor(cur)).catch(() => []) : none, all || !on('payees') ? none : insight('/insight/expense/expense', p(prev), rsFor(prev)).catch(() => []),
    on('goals') ? getAll('/piggy-banks').then(ps => ps.map(normPiggy)).catch(() => []) : none, on('networth') ? App.netWorthHistory().catch(() => null) : null,
    monthOnly || !on('pace') ? none : Promise.all([getAll('/transactions', { start: monthRange(vy, vm - 3).start, end: prev.end, type: 'withdrawal' }).catch(() => []), refundsIn(monthRange(vy, vm - 3).start, prev.end).catch(() => [])]).then(([tx, rs]) => lessRefundTx(tx, rs)),     // three months back: the pace learns from all of them
    on('trends') ? Promise.all(months.map(mo => insight('/insight/expense/category', p(mo), monthsRs).catch(() => []))) : none,
    // The activity grid ignores the month at the top: it covers its own range up to today (from Firefly only, nothing when it is down)
    on('activity') ? (() => { const a0 = actRange === 'all' ? ALL_START : activityRange(actRange, t0, '').start; return Promise.all([getAll('/transactions', { start: a0, end: t0, type: 'withdrawal' }), refundsIn(a0, t0).catch(() => [])]).then(([tx, rs]) => lessRefundTx(tx, rs)).catch(() => null); })() : none,
    // The subscription audit works from the past year's charges (from Firefly only, a note when it can't be reached)
    on('subs') ? subCharges().then(cs => auditSubs(cs, t0)).catch(() => null) : none,
    // Habits work from the last 13 weeks of purchases, whatever month is showing (from Firefly only, nothing when it is down)
    // The scorecard works from the last 12 months and shows nothing when Firefly is down
    scorecardShown() ? loadScore() : none,
    habitsShown() ? getAll('/transactions', { start: addDays(t0, -(HABIT_DAYS - 1)), end: t0, type: 'withdrawal' }).then(tx => tx.map(normGroup).flatMap(g => g.splits.filter(x => x.type === 'withdrawal').map(x => ({ date: String(x.date), amount: x.amount, category: x.category || '' })))).catch(() => null) : none,
    on('spending') && tileOpt('spending', 'style') !== 'bars' ? coreP.then(c => categoryTagBreakdown(cur.start, cur.end, [
      ...arr(c[1]).map(x => ({ name: String(x.name), v: absDiff(x) })),
      ...(sumDiff(c[3]) ? [{ name: 'Uncategorized', v: sumDiff(c[3]) }] : []),
    ])).catch(() => new Map<string, Map<string, number>>()) : Promise.resolve(new Map<string, Map<string, number>>())]);
  slowP.catch(() => {});
  if (r.at) { await Promise.all([coreP, slowP]).catch(() => {}); return; }     // loading a month ahead: the data is all it needs
  const [summary, catNow, catPrev, noCatNow, noCatPrev, trend, recent, budgets, limits, bills, uncat, allTot, prevSoFar] = await coreP;
  const nwKey = Object.keys(summary || {}).find(k => k.startsWith('net-worth-in'));
  const computedNW = own.filter(a => isAsset(a) && a.netWorth).reduce((s, a) => s + a.balance, 0) - loans.filter(l => l.netWorth).reduce((s, l) => s + l.debt, 0);
  // Firefly's own net worth figure only counts the main currency (or converts with its stored rates), so with accounts
  // in other currencies the figure is worked out here from balances converted at today's rate (core/fx.ts)
  const netWorth = nwKey && !FX.needed.length ? num(summary[nwKey].monetary_value) : computedNW;
  const last = all ? allTot! : trend[trend.length - 1], before = all || trend.length < 2 ? { spend: 0 } : soFar ? { spend: prevSoFar || 0 } : trend[trend.length - 2];

  // categories
  const cats = new Map<string, CatRow>();
  arr(catNow).forEach(x => cats.set(x.name, { name: x.name, id: x.id, amt: absDiff(x), prev: 0 }));
  arr(catPrev).forEach(x => { const c = cats.get(x.name) || { name: x.name, id: x.id, amt: 0, prev: 0 }; c.prev = absDiff(x); cats.set(x.name, c); });
  const un = sumDiff(noCatNow), unP = sumDiff(noCatPrev);
  if (un || unP) cats.set('Uncategorized', { name: 'Uncategorized', amt: un, prev: unP });
  rankCats([...cats.values()].map(c => ({ name: c.name, v: c.amt })));     // the feed's category colours follow the donut's

  // (kept for this page across a redraw that only fits a new column count, so the attention card doesn't lose its row meanwhile)
  let unusual: Unusual | null = unusualKept && unusualKept.key === (S.pageKey || '') ? unusualKept.u : null, lastSlow: ApiData[] | null = null;     // odd charges: found after the page is up (below)
  const build = (slow: ApiData[] | null) => {
    lastSlow = slow;
    const [prog, safe, insights, sparks, dayTx, incomeSrc, payNow, payPrev, piggies, nw, prevTx, monthCats, actTx, subAudit, scoreData, habTx, tagTotals] = slow || [];
    const wait = (k: string) => slow ? null : skeletonPanel(k);
    // A card with nothing to show for this month says so rather than vanishing, so the cards around it stay put
    const idle = (k: string, why = future ? 'Fills in once this month starts.' : 'Shows for one month at a time: pick a month at the top.') => quietPanel(k, why);
    const W: [string, unknown][] = [
      ['networth', networthTile(netWorth, slow ? nw : undefined, !all && cur.end < todayIso() ? cur.end : '')],
      ['spent', spentTile(last.spend, future && !last.spend ? 0 : before.spend, soFar ? 'the same point in ' + prev.short : prev.short, trend, all, !!soFar)],
      ['earned', earnedTile(last.income, last.spend, !!soFar)],
      ['insights', monthOnly ? idle('insights') : wait('insights') ?? (insights || quietPanel('insights', 'Nothing unusual this month.'))],
      ['safe', future ? idle('safe') : wait('safe') ?? (safe || idle('safe'))],
      ['attention', attentionPanel({ uncat, uncatQ, bills: arr(bills), budgets: arr(budgets), limits, future, unusual })],
      ['spending', spendingPanel([...cats.values()], future, all, tileOpt('spending', 'count'), tileOpt('spending', 'compare'), noneHref('category', cur), tagTotals)],
      ['budgets', budgetsMini(arr(budgets), limits, all, tileOpt('budgets', 'unset'), all || future ? null : cur)],
      ['cash', balancesPanel('Cash & savings', 'Bank account balances', cashShown.filter(a => !INVEST_RE.test(a.name)), a => a.balance, false, tileOpt('cash', 'sparks') ? sparks : {}, cashShown.filter(a => INVEST_RE.test(a.name)))],
      ['cards', balancesPanel('Credit cards', 'Current balances owed', cardsShown, a => Math.max(0, -a.balance), true, tileOpt('cards', 'sparks') ? sparks : {})],
      ['loans', loansShown.length ? wait('loans') ?? loansPanel(loansShown, prog) : loansPanel(loansShown, {})], ['bills', billsMini(arr(bills), tileOpt('bills', 'days'), 4)],
      ['heatmap', monthOnly ? idle('heatmap') : wait('heatmap') ?? App.heatmapPanel(cur, dayTx.map(normGroup))],
      ['flow', future ? idle('flow') : wait('flow') ?? App.sankeyPanel(arr(incomeSrc), last.income, [...cats.values()].filter(c => c.amt > 0), cur)],
      ['payees', wait('payees') ?? payeesPanel(arr(payNow), arr(payPrev), future, all, tileOpt('payees', 'count'), tileOpt('payees', 'compare'))],
      ['income', future ? idle('income') : wait('income') ?? incomePanel(arr(incomeSrc), all)],
      ['goals', !tileOn('goals') ? 'off' : wait('goals') ?? goalsPanel(piggies, tileOpt('goals', 'done'))],     // (empty without its data, so offered as is)
      ['cashflow', html`<section class="panel chart">${cashFlowAs(trend, tileOpt('cashflow', 'style'))}</section>`],
      ['recent', html`<section class="panel flush"><div style="padding:24px 28px 8px" class="panel-head"><div><h2>Recent transactions</h2></div><a class="link" href="#/transactions">See all</a></div>${txRows(arr(recent).map(normGroup))}</section>`],
      ['activity', wait('activity') ?? activityTile(actTx, actRange, t0)],
      ['pace', monthOnly ? idle('pace') : wait('pace') ?? pacePanel(cur, prev, arr(dayTx).map(normGroup), arr(prevTx).map(normGroup))],
      ['savings', html`<section class="panel chart">${savingsRate(trend)}</section>`],
      ['subs', !tileOn('subs') ? 'off' : wait('subs') ?? subAuditTile(subAudit && !Array.isArray(subAudit) ? subAudit : null)],
      ['habits', !habitsShown() ? (!tileOn('habits') && habitsOn() ? 'off' : '') : wait('habits') ?? habitsTile(habTx, arr(bills), arr(budgets), limits, future, nw, piggies, t0)],
      ['scorecard', scoreCard('scorecard', slow, () => scorecardTile(scoreData as Score | null))],
      ...Object.entries(SC_TILES).map(([k, g]): [string, unknown] => [k, scoreCard(k, slow, () => scoreTile(g, scoreData as Score | null))]),
      ['trends', wait('trends') ?? trendsPanel(months.map(mo => mo.short), monthCats || [], months)],
    ];
    W.forEach(w => { if (w[1] && !tileOn(w[0])) w[1] = 'off'; });     // off: not drawn, only offered under Add cards
    return html`${head('Overview', 'Your money at a glance', html`${monthNav()}${App.dashButton()}`)}${gettingStarted()}${App.dashboard(W)}`;
  };
  // A redraw only to fit a new column count (the sidebar folding) waits for the data too, so cards never drop to placeholders.
  // Saved data (or a fast server): everything is here already, draw once. Another month waits longer, so its cards
  // glide from last month's in one go rather than dropping to placeholders and popping in (last month stays up, dimmed).
  const quick = await Promise.race([slowP, sleep(paint.month || paint.relayout ? 2500 : 60).then(() => null)]);
  // Six months of spending for the odd-charges row: asked for only once the page is drawn and the network is quiet,
  // and only for the current month. Firefly not answering means no row (nothing is kept to show instead).
  const tok0 = S.tok, watch = () => {
    if (all || r.at || !paint.live || vy !== ny || vm !== nm || !tileOn('attention')) return;
    quiet(() => tok0 === S.tok).then(ok => ok ? loadUnusual() : null).then(u => {
      if (!u || tok0 !== S.tok || !u.flags.length) return;
      unusual = u; unusualKept = { key: S.pageKey || '', u }; fillIn(build(lastSlow)); setTimeout(rememberHeights, 600);
    }).catch(() => {});
  };
  if (quick || !paint.live) { paint(build(quick || await slowP)); watch(); setTimeout(rememberHeights, 600); return; }
  const first = build(null), tok = S.tok;
  paint(first);
  const full = build(await slowP);
  if (tok !== S.tok) return;
  if (S.pageHtml !== first || !fillIn(full)) paint(full);
  watch();
  setTimeout(rememberHeights, 600);
};
let unusualKept: { key: string, u: Unusual } | null = null;
// Whether a card on screen already shows what its next drawing would: not counting what the page fits to the window itself
// (features/chartfit.ts scales charts with --sx, --sy and max-height; the Sankey redraws to its card's width), which the
// markup never has, so a refresh or a new column count doesn't swap the card and replay its chart in
function sameTile(a: HTMLElement, b: HTMLElement) {
  if (a.innerHTML === b.innerHTML) return true;
  const plain = (e: HTMLElement) => {
    const c = e.cloneNode(true) as HTMLElement;
    c.querySelectorAll<SVGSVGElement>('svg').forEach(s => {
      s.style.removeProperty('--sx'); s.style.removeProperty('--sy'); s.style.removeProperty('max-height');
      if (!s.getAttribute('style')) s.removeAttribute('style');
      s.removeAttribute('preserveAspectRatio');
      if (s.closest('.sk-box')) { const t = s.textContent || ''; ['viewBox', 'data-w', 'data-h'].forEach(n => s.removeAttribute(n)); s.replaceChildren(document.createTextNode(t)); }
    });
    c.querySelectorAll('details.chart-data, .legend, .sk-box').forEach(n => { if (n.classList.contains('sk-box')) n.removeAttribute('style'); else n.remove(); });     // (added or dropped by the page after it is drawn, features/a11y.ts)
    return c.innerHTML;
  };
  return plain(a) === plain(b);
}
// Replace only the placeholders and the cards that changed, so the numbers already on screen don't redraw.
function fillIn(markup: Html) {
  const v = el('view'), t = document.createElement('template'); t.innerHTML = String(markup);
  if (v.querySelector('#dash.moving')) return true;      // a card is being dragged: keep what's on screen until the next refresh
  const olds = [...v.querySelectorAll('#dash .w')] as HTMLElement[], news = [...t.content.querySelectorAll<HTMLElement>('#dash .w')];
  if (olds.map(w => w.dataset.w).join() !== news.map(w => w.dataset.w).join()) return false;      // a card came or went: redraw it all
  olds.forEach((o, i) => { if (!sameTile(o, news[i])) { if (o.querySelector('.sk')) { const n = news[i]; n.classList.add('pop'); setTimeout(() => n.classList.remove('pop'), 2600); } o.replaceWith(news[i]); } });     // a card arriving plays its chart in
  S.pageHtml = markup;
  bindSwipe();
  if (App.fitSankey) App.fitSankey();
  return true;
}
function activityTile(tx: ApiData[] | null, range: string, today: string) {
  if (!tx) return quietPanel('activity', 'Firefly isn’t answering, so nothing is shown.');
  const buys = tx.map(normGroup).flatMap(g => g.splits.filter(x => x.type === 'withdrawal').map(x => ({ date: String(x.date), amount: x.amount })));
  const first = buys.reduce((m, b) => !m || b.date.slice(0, 10) < m ? b.date.slice(0, 10) : m, '');
  const r = activityRange(range, today, first);
  return activityPanel(buys, r.start, r.end, { range });
}
const scorecardShown = () => SC_KEYS.some(tileOn) && scorecardOn();
// A score card: nothing when the scorecard is switched off in Settings, 'off' (offered under Add cards) when not added, else its loading placeholder or the card
const scoreCard = (k: string, slow: unknown, card: () => Html) => !scorecardOn() ? '' : !tileOn(k) ? 'off' : slow ? card() : skeletonPanel(k);
const habitsShown = () => tileOn('habits') && habitsOn() && !habitsHiddenToday();
function habitsTile(buys: Buy[] | null | undefined, bills: ApiData[], budgets: ApiData[], limits: Record<string, BudgetLimit>, future: boolean, nw: NetWorthPoint[] | null | undefined, goals: Piggy[] | null | undefined, today: string) {
  if (!buys) return quietPanel('habits', 'Firefly isn’t answering, so nothing is shown.');
  const week = addDays(today, 7), live = bills.filter(b => b.attributes.active !== false);
  const lim = budgets.filter(b => limits[String(b.id)] && limits[String(b.id)].amount);
  const risk = future ? [] : lim.filter(b => spentSum(b) >= limits[String(b.id)].amount * budgetAlert() / 100).map(b => String(b.attributes.name));
  const stats = habitStats(buys, today);
  return habitsPanel({ stats, today, nw: nw && nw.map(p => ({ date: p.date, net: p.net })), goals,
    todo: { uncat: stats ? stats.uncategorized : 0, billsDue: live.length ? live.filter(b => billDueDates(b.attributes, { end: week })[0]).length : null, atRisk: lim.length ? risk : null, drafts: drafts().length } });
}
function quietPanel(k: string, why: string) {
  return html`<section class="panel quiet"><h2>${DASH_NAMES[k] || ''}</h2><p class="lead">${why}</p></section>`;
}
// A card's placeholder is as tall as the card was the last time it loaded here (heights only, never any data), so nothing
// shifts when the numbers arrive. The first time at a new width it falls back to a typical height.
const SK_FALLBACK: Record<string, number> = { insights: 120, safe: 70, loans: 90, heatmap: 230, habits: 260, scorecard: 150, scSavings: 150, scConsistency: 150, scBills: 150, scCushion: 150, scTidiness: 150, scDebt: 150, activity: 155, flow: 240, payees: 200, networth: 230, pace: 230, trends: 220 };
const skKey = (k: string) => [k, (el('view') || {}).clientWidth || innerWidth, document.documentElement.getAttribute('data-theme') || '', document.documentElement.lang].join('|');
const skHeights = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem('money.skh') || '{}') || {}; } catch (e) { return {}; } };
export function rememberHeights() {
  const d = document.getElementById('dash');
  if (!d || S.dashEdit || d.querySelector('.sk, [aria-busy]')) return;      // only once every card has arrived
  const h = skHeights();
  d.querySelectorAll<HTMLElement>(':scope .w[data-w]').forEach(w => { const r = w.getBoundingClientRect().height; if (r > 0) h[skKey(w.dataset.w!)] = Math.round(r * 10) / 10; });
  const keys = Object.keys(h); if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(x => delete h[x]);
  try { localStorage.setItem('money.skh', JSON.stringify(h)); } catch (e) { /* storage blocked */ }
}
// The odd-charges row arrives after the page, so the card keeps the room it had last time rather than growing when it lands
const keepHeight = (k: string) => { const h = skHeights()[skKey(k)]; return h ? html` style="min-height:${h}px"` : ''; };
function skeletonPanel(k: string) {
  const known = skHeights()[skKey(k)];
  return html`<section class="panel sk-panel" aria-busy="true"${known ? html` style="height:${known}px;min-height:0;flex:1 0 ${known}px"` : ''}><h2>${DASH_NAMES[k] || ''}</h2><p class="lead">&nbsp;</p><div class="sk"${known ? '' : html` style="height:${SK_FALLBACK[k] || 120}px"`}></div></section>`;
}
function attentionPanel({ uncat, bills, budgets, limits, future, unusual }: { uncat: ApiData, uncatQ: string, bills: ApiData[], budgets: ApiData[], limits: Record<string, BudgetLimit>, future: boolean, unusual?: Unusual | null }) {
  const items: Html[] = [];
  const n = uncat && uncat.meta && uncat.meta.pagination ? uncat.meta.pagination.total : 0;
  const [ny, nm] = nowMonth(), lastMonth = monthRange(ny, nm - 1), cur = monthRange(ny, nm);
  if (!future && !S.all && S.y === ny && S.m === nm && todayIso() < addDays(cur.start, 7)) items.push(html`<a class="row" href="#/recap" data-onclick="event.preventDefault();App.recapLast()"><span class="name">${t('Your {month} recap is ready', { month: lastMonth.label })}</span><span class="neutral">See it →</span></a>`);
  const nd = drafts().length;
  if (nd) items.push(html`<a class="row" href="#/transactions"><span class="name">${nd} draft${nd === 1 ? '' : 's'} to finish</span><span class="neutral">Open →</span></a>`);
  if (n) items.push(html`<a class="row" href="#/inbox"><span class="name">${n} expense${n === 1 ? '' : 's'} without a category</span><span class="neutral">Categorize →</span></a>`);
  if (unusual && unusual.flags.length) {
    const fl = unusual.flags, one = fl.length === 1 ? fl[0] : null;
    items.push(one ? html`<a class="row" href="#/unusual" data-onclick="event.preventDefault();App.editTx('${one.charge.id}')"><span class="name">${one.charge.payee}: ${t(one.why)}</span><span class="neutral">Look →</span></a>`
      : html`<a class="row" href="#/unusual"><span class="name">${fl.length === 1 ? t('1 unusual charge') : t('{count} unusual charges', { count: fl.length })}</span><span class="neutral">Review →</span></a>`);
  }
  const today = todayIso(), week = isoDate(new Date(Date.now() + 7 * 864e5));
  bills.filter(b => b.attributes.active !== false).forEach(b => {
    const d = billDueDates(b.attributes, { end: week })[0];
    if (d) items.push(html`<a class="row" href="#/bills"><span class="name">${b.attributes.name} ${d < today ? html`<span class="up">overdue since ${fmtDay(d)}</span>` : 'due ' + fmtDay(d)}</span><span class="num">${money(billAmount(b.attributes))}</span></a>`);
  });
  if (!future) budgets.forEach(b => {
    const lim = limits[String(b.id)], spent = spentSum(b);
    if (lim && lim.amount && spent > lim.amount) items.push(html`<a class="row" href="#/transactions?budget=${b.id}"><span class="name">${b.attributes.name} is over budget</span><span class="num up">${money0(spent - lim.amount)} over</span></a>`);
    else if (lim && lim.amount && spent >= lim.amount * budgetAlert() / 100) items.push(html`<a class="row" href="#/transactions?budget=${b.id}"><span class="name">◔ ${b.attributes.name} is at ${pctLabel(spent / lim.amount * 100)}</span><span class="num">${money0(lim.amount - spent)} left</span></a>`);
  });
  if (!items.length) return html`<section class="panel attention">${panelHead('Needs attention', 'Quick things to tidy up')}<p class="all-clear"><span aria-hidden="true">✓</span> All caught up</p></section>`;
  // The most urgent first (overdue, over budget, unusual, uncategorized), then upcoming and routine ones, so a recap or a draft never pushes a deadline behind "more"
  const rank = (h: unknown) => { const t = String(h), row = (href: string) => t.startsWith('<a class="row" href="#/' + href + '"'); return /<span class="up">overdue since/.test(t) ? 0 : /is over budget<\/span>/.test(t) ? 1 : row('unusual') ? 2 : row('inbox') ? 3 : row('bills') ? 4 : row('recap') ? 7 : /^<a class="row" href="#\/transactions"><span class="name">\d+ drafts? to finish/.test(t) ? 6 : 5; };
  items.sort((a, b) => rank(a) - rank(b));
  // Two rows at most, so the card is the same height from month to month; the rest open from the heading
  const more = items.length - 2;
  return html`<section class="panel attention"${keepHeight('attention')}><div class="panel-head"><h2>Needs attention</h2>${more > 0 ? html`<button type="button" class="link" data-onclick="App.attMore(this)">${more} more</button>` : ''}</div><p class="lead">Quick things to tidy up</p><div class="list">${htmlList(items.slice(0, 2))}${more > 0 ? html`<div class="att-more" hidden>${htmlList(items.slice(2))}</div>` : ''}</div></section>`;
}
// The bento's number tiles: net worth with its trend, what was spent against last month, what came in and was kept
// until: the end of a past month being looked at, so the change and the line stop there like the big number does
function networthTile(netWorth: number, pts: NetWorthPoint[] | null | undefined, until = '') {
  if (pts && until) pts = pts.filter(p => p.date <= until);
  const d = pts && pts.length > 1 ? netWorth - pts[0].net : null;
  const line = pts === undefined ? html`<div class="sk"></div>` : pts && pts.length > 1 ? nwLine(pts, d! >= 0 ? 'var(--good)' : 'var(--spend)') : '';
  return html`<section class="panel stat nw"${pts === undefined ? keepHeight('networth') : ''}><div class="panel-head"><a class="eyebrow nw-tl" href="#/timeline" title="Open the timeline">Net worth<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a>${nwGear()}</div>${nwOptsForm()}<div class="big num go-num${netWorth < 0 ? ' negative' : ''}" data-count="${netWorth}" data-go="#/accounts" title="See your accounts">${money0(netWorth)}</div><div class="sub-s">${d === null ? html`&nbsp;` : html`<span class="${d >= 0 ? 'down' : 'up'}">${d >= 0 ? '▲' : '▼'} ${money0(Math.abs(d))}</span> over ${nwWords()}`}</div>${line}</section>`;
}
// Last month from its start up to the same day of the month as today (the same number of days in, for a custom month start)
export function samePoint(cur: { start: string }, prev: { start: string, end: string }, today: string) {
  const e = addDays(prev.start, daysBetween(cur.start, today));
  return { start: prev.start, end: e < prev.end ? e : prev.end };
}
function spentTile(spend: number, before: number, prevShort: string, trend: CashMonth[], all: boolean, part = false) {
  const change = before ? (spend - before) / before * 100 : 0, bars = trend.map(t => t.spend);
  return html`<section class="panel stat"><div class="eyebrow">Spent${part ? ' so far' : ''}</div><div class="stat-v num go-num" data-count="${spend}" data-go="${txHref({ type: 'withdrawal' })}" title="See these expenses">${money0(spend)}</div><div class="sub-s">${all ? 'of all time' : before ? html`<span class="${change > 0 ? 'up' : 'down'}">${change > 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(0)}%</span> vs ${prevShort}` : html`&nbsp;`}</div>${all ? '' : sparkBars(bars, Math.max(1, ...bars), trend.map(t => t.label + ' · ' + money0(t.spend)), trend.map(t => t.start && t.end ? txHref({ type: 'withdrawal' }, { start: t.start, end: t.end }) : ''))}</section>`;
}
// What came in, what went out, and what was kept: two bars on the same scale, so a month that ran over shows it at a glance
function earnedTile(income: number, spend: number, part = false) {
  const kept = income - spend, pct = income > 0 ? Math.round(kept / income * 100) : 0, top = Math.max(income, spend, 1);
  const bar = (label: string, v: number, c: string) => html`<div class="io-r" data-go="${txHref({ type: c === 'in' ? 'deposit' : 'withdrawal' })}"><span class="io-l">${label}</span><span class="io-t"><i class="${c}" style="width:${(v / top * 100).toFixed(1)}%"></i></span><span class="io-v num">${money0(v)}</span></div>`;
  const sub = !income && !spend ? 'Nothing came in yet' : kept >= 0 ? html`Kept <span class="down num">${money0(kept)}</span>${income ? html` · <span class="${part ? 'neutral' : ''}"${part ? html` title="Not final: the month isn't over"` : ''}>${pct}%</span>` : ''}` : html`<span class="up num">${money0(-kept)}</span> more out than in`;
  return html`<section class="panel stat earned"><div class="eyebrow">Earned${part ? ' so far' : ''}</div><div class="stat-v num go-num" data-count="${income}" data-go="${txHref({ type: 'deposit' })}" title="See this income">${money0(income)}</div><div class="sub-s">${sub}</div><div class="io">${bar('In', income, 'in')}${bar('Out', spend, kept < 0 ? 'over' : 'out')}</div></section>`;
}
function spendingPanel(cats: CatRow[], future: boolean, all: boolean, count = 6, compare = true, uncat = '', tagTotals?: Map<string, Map<string, number>>) {
  const cmp = compare && !all, total = cats.reduce((t, c) => t + c.amt, 0);
  const items = cats.map(c => {
    const d = c.amt - c.prev;
    const vs = !cmp ? '' : !c.prev ? ' · ' + t('new') : Math.abs(d) < 1 ? ' · ' + t('same') : html` · <span class="${d > 0 ? 'up' : 'down'}">${money0(Math.abs(d))} ${t(d > 0 ? 'more' : 'less')}</span>`;
    return { name: c.name, v: c.amt, href: c.id ? '#/transactions?category=' + c.id : c.name === 'Uncategorized' ? uncat || undefined : undefined, sub: html`${money0(c.amt)}${vs}`, children: [...(tagTotals?.get(c.name) || new Map())].map(([name, v]) => ({ name, v })) };
  });
  const chart = shareChart(items, html`<span class="eyebrow">Spent</span><strong class="num">${money0(total)}</strong>`, 'Spending by category', { limit: count, ring: tileOpt('spending', 'style') !== 'bars', go: txHref({ type: 'withdrawal' }), rest: '#/categories' });
  return html`<section class="panel">${panelHead('Where it went', html`Spending by category ${all ? 'of all time' : 'this month'}${cmp ? ', against last month' : ''}`)}${chart || html`${emptyNote(html`${future ? 'This month hasn’t started yet.' : 'No spending recorded ' + (all ? 'yet.' : 'this month.')}`)}`}</section>`;
}
// A card row: the whole row opens the account; Pay now (owed > 0) opens a transfer to the card for what is owed, like Pay now on a bill
export function payRow(a: Account, v: number, paidOff: boolean, sparks: any = {}, nv = v) {      // nv: the same figure in the account's own currency
  const main = html`<span class="name">${a.name}</span>${sparks[a.id] ? App.sparkline(sparks[a.id], paidOff) : ''}<span class="num">${paidOff && !v ? html`<span class="down">Paid off</span>` : acctAmt(a, nv, v)}</span>`;
  if (!(paidOff && v > 0)) return html`<a class="row" href="#/account/${a.id}">${main}</a>`;
  return html`<div class="row payrow"><a class="rowmain" href="#/account/${a.id}">${main}</a><button type="button" class="btn small primary" data-onclick="App.cardPay('${a.id}')" aria-label="Pay ${a.name} now">Pay now</button></div>`;
}
function balancesPanel(title: string, lead: string, items: Account[], val: (a: Account) => number, paidOff: boolean, sparks: any = {}, invest: Account[] = []) {
  const rows = htmlList([...items].sort((a, b) => val(b) - val(a)).map(a => payRow(a, val(a), paidOff, sparks, a.nat ? val({ ...a, ...a.nat }) : val(a))));
  const left = [...new Set([...items, ...invest].filter(a => a.unconv).map(a => a.currency))];
  return html`<section class="panel">${panelHead(title, lead)}${items.length ? html`<div class="total num">${money0(items.reduce((s, a) => s + val(a), 0))}</div>${left.length ? html`<p class="sub-s fx-left">Leaves out ${left.join(', ')} (not converted)</p>` : ''}<div class="list">${rows}</div>` : html`${emptyNote(html`None yet. <a class="link" href="#/accounts">Add an account</a>`)}`}${invest.length ? html`<a class="row" href="#/accounts" style="margin-top:8px;padding-top:12px;border-top:1px solid var(--line);text-decoration:none;color:inherit"><span class="name">${t('Investments')}</span><span class="num neutral" style="text-decoration:none">${money0(invest.reduce((s, a) => s + val(a), 0))}</span></a>` : ''}</section>`;
}
function loansPanel(loans: Account[], prog: any = {}) {
  // The biggest four; the rest are a tap away on Loans, so one long list doesn't set the height of its whole row
  const sorted = [...loans].sort((a, b) => b.debt - a.debt), more = sorted.length > 4 ? sorted.length - 3 : 0;
  const rows = htmlList(sorted.slice(0, more ? 3 : undefined).map(l => {
    const pr = prog[l.id] || {}, paid = l.debt ? pr.pct ?? null : null;
    // The same amortization the loan planner uses (payment minus interest each month), not a plain debt ÷ payment
    // guess, so the two pages don't show a different payoff time for the same loan.
    const rate = monthlyRate(l);
    const months = pr.monthly > 0 && l.debt > 0
      ? (rate > 0 && pr.monthly > l.debt * rate ? Math.ceil(Math.log(pr.monthly / (pr.monthly - l.debt * rate)) / Math.log(1 + rate)) : rate > 0 ? 0 : Math.ceil(l.debt / pr.monthly))
      : 0;
    const bits: string[] = [];
    if (paid !== null) bits.push(paid.toFixed(0) + '% paid' + (pr.repaid ? ' (' + money0(pr.repaid) + ' of ' + money0(pr.borrowed) + ')' : ' of ' + money0(pr.borrowed)));
    if (months) bits.push('about ' + months + ' month' + (months === 1 ? '' : 's') + ' to go at ' + money0(pr.monthly) + '/mo');
    else if (pr.monthly > 0) bits.push(money0(pr.monthly) + '/mo doesn’t cover the interest');
    else if (l.debt) bits.push('no payments in the last 3 months');
    if (!l.debt) bits.push('Paid off');
    return html`<div style="padding:12px 0;border-top:1px solid var(--line)"><a class="row" href="#/account/${l.id}" style="text-decoration:none"><span class="name">${l.name}</span><span class="num">${acctAmt(l, (l.nat || l).debt, l.debt, money0)}</span></a>${paid ? html`<div class="track"><div class="fill good" style="width:${paid.toFixed(1)}%"></div></div>` : ''}<div class="sub-s">${bits.join(' · ')}</div></div>`;
  }));
  return html`<section class="panel">${panelHead('Loans', 'Remaining balance and payoff progress', { href: '#/loans', label: 'Plan payoff' })}${loans.length ? html`<div class="total num" style="margin-bottom:4px">${money0(loans.reduce((s, l) => s + l.debt, 0))}</div><div class="loan-rows">${rows}${more ? html`<a class="row more" href="#/loans" style="padding:12px 0;border-top:1px solid var(--line)"><span class="name">${more} more</span><span class="neutral">→</span></a>` : ''}</div>` : html`${emptyNote(html`No loans. <a class="link" href="#/accounts">Add one</a>`)}`}</section>`;
}
export function cashFlow(trend: CashMonth[]) {
  const W = window.innerWidth < 600 ? 420 : window.innerWidth >= 1700 ? 1500 : 960, H = 210, top = 10, bottom = 28, n = trend.length;
  const max = Math.max(1, ...trend.flatMap(t => [t.income, t.spend])), slot = W / n, bw = Math.min(34, slot / 4);
  const yy = (v: number) => top + (H - top - bottom) * (1 - v / max);
  const bars = htmlList(trend.map((t, i) => {
    const cx = slot * i + slot / 2;
    return html`<g class="col"><rect class="hit" x="${slot * i}" y="0" width="${slot}" height="${H}" fill="transparent" data-i="${i}"${t.go ? html` data-go="${t.go}" style="cursor:pointer"` : ''}></rect><rect class="band" x="${slot * i + 4}" y="${top - 6}" width="${slot - 8}" height="${H - bottom - top + 6}" rx="10"></rect><rect data-i="${i}" x="${cx - bw - 3}" y="${yy(t.income)}" width="${bw}" height="${H - bottom - yy(t.income)}" rx="6" fill="var(--income)" class="bar" style="--j:${i};color:var(--income)${t.go ? ';cursor:pointer' : ''}"><title>Earned ${money0(t.income)}</title></rect><rect data-i="${i}" x="${cx + 3}" y="${yy(t.spend)}" width="${bw}" height="${H - bottom - yy(t.spend)}" rx="6" fill="var(--spend)" class="bar" style="--j:${i};color:var(--spend)${t.go ? ';cursor:pointer' : ''}" opacity=".85"><title>Spent ${money0(t.spend)}</title></rect><text x="${cx}" y="${H - 7}" text-anchor="middle">${t.label}</text></g>`;
  }));
  const full = fullMonths(trend), avgS = full.reduce((s, t) => s + t.spend, 0) / full.length, avgK = full.reduce((s, t) => s + t.income - t.spend, 0) / full.length;
  S.chartData = trend;
  return html`${panelHead('Cash flow', html`Earned vs. spent over the last ${n === 6 ? 'six' : n} months · click a month to open it`)}<svg class="flowchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Income and spending by month"><line x1="0" x2="${W}" y1="${H - bottom}" y2="${H - bottom}" stroke="var(--line)"/>${bars}</svg><div style="display:flex;gap:40px;margin-top:20px"><div><div class="eyebrow">Avg. spent / month</div><div class="num" style="font-size:21px">${money0(avgS)}</div></div><div><div class="eyebrow">Avg. kept / month</div><div class="num" style="font-size:21px">${money0(avgK)}</div></div></div><div class="legend"><span><i style="background:var(--income)"></i>Earned</span><span><i style="background:var(--spend)"></i>Spent</span></div>`;
}
// The Cash flow tile drawn as its ⚙ says: bars (cashFlow above), smooth lines, or what was kept each month
function cashFlowAs(trend: CashMonth[], style: string) {
  if (style === 'bars') return cashFlow(trend);
  const n = trend.length, months = n === 6 ? 'six' : String(n);
  if (style === 'lines') return html`${panelHead('Cash flow', html`Earned vs. spent over the last ${months} months`)}${twoLines(trend.map(t => ({ label: t.label, a: t.income, b: t.spend, go: t.go })), ['Earned', 'Spent'], ['var(--income)', 'var(--spend)'], 'Income and spending by month', { w: window.innerWidth < 600 ? 420 : window.innerWidth >= 1700 ? 1500 : 960, h: 240 })}`;
  const full = fullMonths(trend), kept = full.reduce((s, t) => s + t.income - t.spend, 0);
  return html`${panelHead('Cash flow', html`What you kept each month · ${money0(kept / full.length)} a month on average`)}${barChart(trend.map(t => ({ label: t.label, v: t.income - t.spend, go: t.go })), v => (v < 0 ? '−' : '') + money0(Math.abs(v)), 'Earned minus spent by month', { w: window.innerWidth < 600 ? 420 : window.innerWidth >= 1700 ? 1500 : 960, h: 220 })}`;
}
// Spending pace: where this month's running total is against the same day last month, and where it's heading
function pacePanel(cur: Period, prev: Period, now: { date: string, total: number }[], before: { date: string, total: number }[]) {
  const daysIn = (x: Period) => daysBetween(x.start, x.end) + 1;      // a month can start on any day
  const byDay = (gs: { date: string, total: number }[], x: Period) => { const n = daysIn(x), v = Array(n).fill(0); gs.forEach(g => { const d = daysBetween(x.start, String(g.date).slice(0, 10)); if (d >= 0 && d < n) v[d] += g.total; }); return v; };
  const dim = daysIn(cur), t = todayIso(), sofar = t >= cur.start && t <= cur.end ? daysBetween(cur.start, t) + 1 : t < cur.start ? 0 : dim;
  const inMonth = (m: Period) => before.filter(g => String(g.date).slice(0, 10) >= m.start && String(g.date).slice(0, 10) <= m.end), older = [2, 3].map(k => monthRange(cur.y!, cur.m! - k));
  const a = byDay(now, cur).slice(0, sofar), b = byDay(inMonth(prev), prev), past = [b, ...older.map(m => byDay(inMonth(m), m))];
  const spent = a.reduce((s, v) => s + v, 0), then = b.slice(0, sofar).reduce((s, v) => s + v, 0), d = spent - then;
  const range = monthEnd(spent, sofar, dim, past), ahead = range ? range.mid : paceForecast(spent, sofar, dim, b);
  // A likely range once there are 3 months to judge by; before that it is an early guess
  const spread = range && !range.low && range.hi - range.lo >= 1 ? html` <span class="sub-s" title="Based on how this method did on your last ${range.months} months">(likely ${money0(range.lo)}–${money0(range.hi)})</span>` : range && range.low ? html` <span class="sub-s" title="Only ${range.months} past month${range.months === 1 ? '' : 's'} to go on">(early guess)</span>` : '';
  const line = !sofar ? 'This month hasn’t started yet.' : !then ? html`<strong class="num">${money0(spent)}</strong> spent so far${ahead ? html` · heading for about <strong class="num">${money0(ahead)}</strong>` : ''}` :
    html`<strong class="num">${money0(spent)}</strong> by day ${sofar}: <span class="${d > 0 ? 'up' : 'down'}">${money0(Math.abs(d))} ${d > 0 ? 'more' : 'less'}</span> than by this day last month${ahead ? html` · heading for about <strong class="num">${money0(ahead)}</strong>${spread}` : ''}`;
  return html`<section class="panel chart">${panelHead('Spending pace', line)}${sofar ? paceChart(a, b, dim, [cur.short, prev.short], d => { const iso = addDays(cur.start, d - 1); return txHref({ type: 'withdrawal' }, { start: iso, end: iso }); }) : ''}</section>`;
}
// Savings rate: the share of each month's income you kept
function savingsRate(trend: CashMonth[]) {
  const pts = trend.map(t => ({ label: t.label, v: t.income > 0 ? Math.round((t.income - t.spend) / t.income * 100) : null, go: t.go, part: !!t.end && !!t.start && t.start <= todayIso() && t.end >= todayIso() }));
  const fm = fullMonths(trend), all = pts.filter(p => p.v != null) as { v: number }[], part = pts.filter((p, i) => p.v != null && fm.includes(trend[i])) as { v: number }[], got = part.length ? part : all, kept = (got === part ? fm : trend).filter(t => t.income > 0), inc = kept.reduce((s, t) => s + t.income, 0), avg = inc > 0 ? Math.round(kept.reduce((s, t) => s + t.income - t.spend, 0) / inc * 100) : 0;      // total kept ÷ total income, not the mean of the monthly percentages
  return html`${panelHead('Savings rate', html`${got.length ? html`How much of each month’s income you kept · <strong>${avg}%</strong> on average` : 'Shows up once income is recorded'}`)}${got.length ? barChart(pts, v => v + '%', 'Share of income kept each month') : ''}`;
}
// Category trends: the biggest categories over the chart's months, this month against their usual
function trendsPanel(labels: string[], months: ApiData[][], ranges: Period[]) {
  const by = new Map<string, { id?: string, v: number[] }>();
  months.forEach((cs, i) => arr(cs).forEach(c => { const r = by.get(c.name) || { id: c.id, v: Array(months.length).fill(0) }; r.v[i] += absDiff(c); by.set(c.name, r); }));
  const top = [...by.entries()].map(([name, r]) => ({ name, ...r, sum: r.v.reduce((s, x) => s + x, 0) })).filter(r => r.sum > 0).sort((a, b) => b.sum - a.sum).slice(0, 6);
  const max = Math.max(1, ...top.flatMap(r => r.v));
  const rows = htmlList(top.map(r => {
    const now = r.v[r.v.length - 1], past = r.v.slice(0, -1), usual = past.length ? past.reduce((s, x) => s + x, 0) / past.length : 0, d = usual ? (now - usual) / usual * 100 : 0;
    const name = r.id ? html`<a href="#/transactions?category=${r.id}" style="text-decoration:none">${r.name}</a>` : r.name;
    return html`<div class="trend-row"><span class="name">${name}<span class="sub-s">${usual ? html`<span class="${d > 0 ? 'up' : 'down'}">${Math.abs(d) < 5 ? t('about usual') : t('{percentage}% {direction} usual', { percentage: Math.round(Math.abs(d)), direction: t(d > 0 ? 'above' : 'below') })}</span>` : t('new')}</span></span>${sparkBars(r.v, max, r.v.map((v, i) => labels[i] + ' · ' + money0(v)), r.id ? ranges.map(mo => txHref({ category: r.id }, mo)) : undefined)}<span class="num">${money0(now)}</span></div>`;
  }));
  return html`<section class="panel">${panelHead('Category trends', html`Your biggest categories, ${labels[0]} to ${labels[labels.length - 1]}`)}${rows ? html`<div class="trends">${rows}</div>` : html`${emptyNote('No spending recorded yet.')}`}</section>`;
}
// Each budget as a ring of how much of it is used, and what's left
function budgetsMini(budgets: ApiData[], limits: Record<string, BudgetLimit>, all: boolean, unset = true, cur: Period | null = null) {
  const entries = budgets.filter(b => b.attributes.active !== false && (unset || all || limits[String(b.id)])).map(b => {
    const spent = spentSum(b), lim = limits[String(b.id)];
    const pct = lim && lim.amount ? spent / lim.amount * 100 : 0, cls = !lim || !lim.amount ? '' : pct > 100 ? 'over' : pct >= budgetAlert() ? 'warn' : 'good';
    const sub = lim && lim.amount ? pct > 100 ? html`<span class="up">${money0(spent - lim.amount)} over</span>` : html`${money0(lim.amount - spent)} left` : html`${money0(spent)} spent`;
    return [pct, html`<a class="bring" href="#/transactions?budget=${b.id}"${lim && lim.amount ? html` aria-label="${b.attributes.name}: ${Math.round(pct)}% of the budget used${pct > 100 ? ', ' + money0(spent - lim.amount) + ' over' : ', ' + money0(lim.amount - spent) + ' left'}"` : ''}>${ring(pct, cls, '', lim && lim.amount ? '' : '–')}<span class="name">${b.attributes.name}</span><span class="sub-s num">${sub}</span></a>`] as [number, Html];
  });
  // A glance, not a list: past six budgets the most used come first, and the rest are one tap away
  const shown = entries.length > 6 ? [...entries].sort((x, y) => y[0] - x[0]).slice(0, 6) : entries;
  const rows = htmlList(shown.map(e => e[1]));
  const more = entries.length - shown.length;

  // How many are running ahead of their month (the Budgets page has each one's history and pace)
  const t = todayIso(), ahead = !cur ? 0 : budgets.filter(b => {
    const lim = limits[String(b.id)], spent = spentSum(b), p = b.attributes.active !== false && lim ? budgetPace(spent, lim.amount, cur.start, cur.end, t, budgetAlert()) : null;
    return p && (p.tone === 'warn' || p.tone === 'over');
  }).length;
  const periodLabel = all ? 'Spent of all time' : cur && !(t >= cur.start && t <= cur.end) ? cur.label : 'This month';
  return html`<section class="panel">${panelHead('Budgets', html`${periodLabel}${ahead ? html` · <span class="up">${ahead} over or near limit</span>` : ''}`, { href: '#/budgets', label: 'Insights' })}${rows ? html`<div class="brings">${rows}</div>${more > 0 ? html`<a class="link" href="#/budgets" style="display:inline-block;margin-top:12px">${more} more</a>` : ''}` : html`${emptyNote(html`No budgets yet. <a class="link" href="#/budgets">Set up a budget</a>`)}`}</section>`;
}
// Where the money went by who was paid (Firefly's expense accounts), against last month
function payeesPanel(now: ApiData[], prev: ApiData[], future: boolean, all: boolean, count = 8, compare = true) {
  const before = Object.fromEntries(prev.map(x => [String(x.id), absDiff(x)]));
  const rows = now.map(x => ({ id: String(x.id), name: x.name, amt: absDiff(x), prev: before[String(x.id)] || 0 })).filter(x => x.amt > 0);
  const total = rows.reduce((t, x) => t + x.amt, 0);
  const items = rows.map(x => {
    const d = x.amt - x.prev;
    const vs = all || !compare ? '' : !x.prev ? ' · ' + t('new') : Math.abs(d) < 1 ? ' · ' + t('same') : html` · <span class="${d > 0 ? 'up' : 'down'}">${money0(Math.abs(d))} ${t(d > 0 ? 'more' : 'less')}</span>`;
    return { name: x.name, v: x.amt, href: '#/account/' + x.id, sub: html`${money0(x.amt)}${vs}` };
  });
  const chart = shareChart(items, html`<span class="eyebrow">Paid</span><strong class="num">${money0(total)}</strong>`, 'Spending by payee', { limit: count, other: 'Everyone else', ring: tileOpt('payees', 'style') !== 'bars', go: txHref({ type: 'withdrawal' }) });
  return html`<section class="panel">${panelHead('Top payees', html`Who you paid the most ${all ? 'of all time' : 'this month'}`)}${chart || html`${emptyNote(html`${future ? 'This month hasn’t started yet.' : 'No spending recorded ' + (all ? 'yet.' : 'this month.')}`)}`}</section>`;
}
function incomePanel(sources: ApiData[], all: boolean) {
  const rows = sources.map(x => ({ id: String(x.id), name: x.name, v: absDiff(x) })).filter(x => x.v > 0);
  const total = rows.reduce((t, x) => t + x.v, 0);
  const chart = shareChart(rows.map(x => ({ name: x.name, v: x.v, href: '#/account/' + x.id, sub: money(x.v) })), html`<span class="eyebrow">Earned</span><strong class="num">${money0(total)}</strong>`, 'Income by source', { go: txHref({ type: 'deposit' }) });
  return html`<section class="panel">${panelHead('Income sources', html`Where your money came from ${all ? 'of all time' : 'this month'}`)}${chart || html`${emptyNote(html`No income recorded ${all ? 'yet.' : 'this month.'}`)}`}</section>`;
}
function goalsPanel(piggies: Piggy[], done = true) {
  const live = (piggies || []).filter(p => p.active && p.target > 0 && (done || p.current < p.target));
  if (!live.length) return '';
  S.piggyCache = { ...S.piggyCache, ...Object.fromEntries(live.map(p => [p.id, p])) };      // for Add money
  const rows = htmlList(live.sort((a, b) => (a.targetDate || '9999').localeCompare(b.targetDate || '9999')).map(p => {
    const pct = Math.min(100, p.current / p.target * 100), pace = paceBits(p);
    return html`<div class="cat"><div class="row"><span class="name">${p.name} ${pace.chip}</span><span class="num">${money0(p.current)} <span class="neutral">of ${money0(p.target)}</span></span></div><div class="track"><div class="fill good" style="width:${pct.toFixed(1)}%"></div></div><div class="sub" style="display:flex;gap:8px;align-items:baseline"><span>${pct.toFixed(0)}% saved · ${pace.line}</span>${p.left > 0 ? html`<button class="link" style="margin-left:auto;flex:none" data-onclick="App.piggyMoney('${p.id}',1)">+ Add</button>` : ''}</div></div>`;
  }));
  return html`<section class="panel">${panelHead('Savings goals', 'Piggy bank progress', { href: '#/piggy', label: 'All goals' })}<div class="goal-rows">${rows}</div></section>`;
}
function billsMini(bills: ApiData[], days = 45, max = 0) {
  // A bill with no due date in the window falls back to Firefly's "next expected" date, which can be months
  // away, so only keep dates that really fall within the days this card is about (45 at most: what's fetched).
  const t = todayIso(), end = addDays(t, Math.min(45, days));
  // A date a payment already covered (paid early, or in parts) is not coming up, even when Firefly still expects it
  const nextOf = (b: ApiData) => { const at = b.attributes, nm = String(at.next_expected_match || '').slice(0, 10); return billDueDates(at)[0] || (nm && !billSettled(at, { start: nm, end: nm }).length ? nm : ''); };
  const live = bills.filter(b => b.attributes.active !== false).map(b => ({ b, next: nextOf(b) }));
  const nextById = Object.fromEntries(live.map(x => [String(x.b.id), x.next]));
  // The parts of a split bill are one row: the earliest date, the total, Pay all
  const up = groupBills(live.map(x => x.b)).map(i => { const ds = i.parts.map(p => nextById[String(p.id)]).filter(Boolean).sort(); return { i, next: ds[0] || '', pay: i.parts.filter(p => billDueDates(p.attributes)[0]).map(p => String(p.id)) }; })
    .filter(x => x.next && x.next <= end).sort((a, b) => a.next.localeCompare(b.next));
  S.billCache = { ...S.billCache, ...Object.fromEntries(up.flatMap(x => x.i.parts.map(p => [String(p.id), p.attributes]))) };      // for Pay now
  const more = max && up.length > max ? up.length - max : 0;      // (the tile shows the first few, All bills the rest)
  const rows = htmlList(up.slice(0, more ? max - 1 : undefined).map(({ i, next, pay }) => html`<div class="row"><span class="name">${i.name}<br><span class="sub-s">${next < t ? html`<span class="up">Overdue since ${fmtDate(next)}</span>` : 'Due ' + fmtDate(next)}${i.parts.length > 1 ? ' · ' + i.parts.length + ' parts' : ''}</span></span><span class="bill-end"><span class="num">${money(i.parts.filter(p => nextById[String(p.id)]).reduce((s, p) => s + billAmount(p.attributes), 0))}</span>${pay.length ? html`<button class="btn small primary" data-onclick="App.billPayAll('${pay.join(',')}')">${pay.length > 1 ? 'Pay all' : 'Pay now'}</button>` : ''}</span></div>`));
  return html`<section class="panel">${panelHead('Coming up', html`Bills due in the next ${Math.min(45, days)} days`, { href: '#/bills', label: 'All bills' })}${rows ? html`<div class="list">${rows}${more ? html`<a class="row more" href="#/bills"><span class="name">${more + 1} more</span><span class="neutral">→</span></a>` : ''}</div>` : html`${emptyNote('Nothing due soon.')}`}</section>`;
}

function attMore(b: HTMLElement) {
  const m = b.closest('.attention')!.querySelector<HTMLElement>('.att-more'); if (!m) return;
  m.hidden = !m.hidden; b.textContent = m.hidden ? m.children.length + ' more' : 'Fewer';
}
// The Activity range chips: redraw only that card from its own data (the page, scroll and other cards stay as they are)
let actTok = 0;
async function activityRedraw(): Promise<boolean> {
  const sec = document.querySelector<HTMLElement>('#dash .w[data-w="activity"] > section.panel'); if (!sec) return false;
  const tok = ++actTok, range = String(tileOpt('activity', 'range') || 'year'), t0 = todayIso();
  const a0 = range === 'all' ? ALL_START : activityRange(range, t0, '').start;
  const tx = await Promise.all([getAll('/transactions', { start: a0, end: t0, type: 'withdrawal' }), refundsIn(a0, t0).catch(() => [])]).then(([x, rs]) => lessRefundTx(x, rs)).catch(() => null);
  if (tok !== actTok) return true;      // a newer chip press owns the card now
  if (!sec.isConnected) return false;
  const tpl = document.createElement('template'); tpl.innerHTML = String(activityTile(tx, range, t0));
  const next = tpl.content.firstElementChild; if (!next) return false;
  sec.replaceWith(next);
  return true;
}
// The Net worth range chips: same idea. The tile keeps its size (the line becomes a same-height placeholder while the
// history loads) and shows nothing for the line if Firefly doesn't answer; the rest of the page and the scroll stay put.
let nwTok = 0;
async function nwRedraw(): Promise<boolean> {
  const sec = document.querySelector<HTMLElement>('#dash .w[data-w="networth"] > section.panel'); if (!sec) return false;
  const big = sec.querySelector<HTMLElement>('.big'); if (!big) return false;
  const value = +(big.dataset.count || 0), tok = ++nwTok;
  const swap = (pts: NetWorthPoint[] | null | undefined) => {
    const tpl = document.createElement('template'); tpl.innerHTML = String(networthTile(value, pts));
    const next = tpl.content.firstElementChild; if (!next || !sec.isConnected) return false;
    sec.replaceWith(next); return true;
  };
  if (!swap(undefined)) return false;
  const pts = await App.netWorthHistory().catch(() => null);
  if (tok !== nwTok) return true;
  const now = document.querySelector<HTMLElement>('#dash .w[data-w="networth"] > section.panel'); if (!now) return false;
  const tpl = document.createElement('template'); tpl.innerHTML = String(networthTile(value, pts));
  const next = tpl.content.firstElementChild; if (!next) return false;
  now.replaceWith(next);
  return true;
}
const methods = { attMore, activityRedraw, nwRedraw };
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
