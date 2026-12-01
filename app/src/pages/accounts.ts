import { Html, html, htmlList } from '../core/html';
import { api, getAll } from '../core/api';
import { busy } from '../core/auth';
import { absDiff, App, arr, el, type Field, fmtDate, fmtDay, isoDate, money, money0, moneyIn, monthRange, nowMonth, num, parseIso, period, S, sumDiff, today, todayIso, viewYM } from '../core/base';
import { closeDrawer, confirmBox, formError, head, monthNav, openDrawer, opt, toast, backLink } from '../core/dom';
import { type Group, acctAmt, fxEq, nameAvatar, nativeFor, normGroup, openingRepairs, txRows } from '../core/feed';
import { sumPrimary } from '../core/fx';
import { logoDomain, setLogoSite } from '../core/logo';
import { LS, addDays, daysBetween } from '../core/helpers';
import { type Account, invalidate, isAsset, isCard, isLiab, lists, normAccount, planText, stripPlan, withPlan } from '../core/lists';
import { VIEWS, hashWith, route } from '../core/router';
import { loanHistory } from './loans';
import { INTEREST_RE, runway, runwayPanel } from '../features/moneyhealth';
import { insight } from '../features/refunds';
import { emptyNote, panelHead, kpi } from '../core/ui';

/* ================= Accounts ================= */
const ROLE_LABEL: Record<string, string> = { defaultAsset: 'Checking / default', savingAsset: 'Savings', sharedAsset: 'Shared', cashWalletAsset: 'Cash wallet', ccAsset: 'Credit card' };
// How long the cash and savings would last at the last three full months' spending. Nothing is shown if Firefly can't say.
async function runwayCard(accts: Account[]) {
  try {
    const [y, m] = nowMonth();
    const spent = await Promise.all([3, 2, 1].map(k => insight('/insight/expense/total', monthRange(y, m - k)).then(sumDiff)));
    const r = runway(accts.filter(a => a.active && a.netWorth && isAsset(a) && !isCard(a)), spent, +LS.get('fundMonths', 6) || 6);
    return r ? runwayPanel(r) : '';
  } catch (e) { return ''; }
}
const ownAmt = acctAmt;
// A group's total in the main currency, added in whole cents (core/fx.ts). Accounts with no rate are left out, and the total says so.
function groupTotal(items: Account[], pick: (x: { balance: number, debt: number }) => number) {
  const t = sumPrimary(items.map(a => ({ amount: pick(a.nat || a), code: a.currency })));
  return { text: money(t.total), note: t.left.length ? ' · leaves out ' + t.left.join(', ') + ' (not converted)' : '' };
}
function fundMonths(v: string) { LS.set('fundMonths', +v || 6); route(); }
VIEWS.accounts = async (r, paint) => {
  const L = await lists(true);
  const tab = ['assets', 'cards', 'liabilities', 'expense', 'revenue'].includes(r.q.tab) ? r.q.tab : 'assets';      // from the address bar: only a known tab, it ends up in a click handler
  const [prog, runwayHtml] = await Promise.all([tab === 'liabilities' ? loanHistory(L.accounts.filter(isLiab)) : {}, tab === 'assets' ? runwayCard(L.accounts) : '']) as [Record<string, any>, Html | string];
  // Payees and income sources show how much went through each one in the period picked at the top
  const flow = tab === 'expense' || tab === 'revenue', cur = period(), sums: Record<string, number> = {};
  if (flow) for (const x of arr(await insight(tab === 'expense' ? '/insight/expense/expense' : '/insight/income/revenue', { start: cur.start, end: cur.end }).catch(() => []))) sums[x.id] = (sums[x.id] || 0) + absDiff(x);
  const show = r.q.inactive === '1';
  const sets: Record<string, Account[]> = {
    assets: L.accounts.filter(a => isAsset(a) && !isCard(a)), cards: L.accounts.filter(isCard), liabilities: L.accounts.filter(isLiab),
    expense: L.accounts.filter(a => a.type === 'expense'), revenue: L.accounts.filter(a => a.type === 'revenue'),
  };
  let items = sets[tab] || []; const inactiveCount = items.filter(a => !a.active).length;
  if (!show) items = items.filter(a => a.active);
  const tabLink = (k: string, label: string) => html`<a href="#/accounts?tab=${k}" class="${tab === k ? 'on' : ''}">${label} <span class="neutral">${sets[k].filter(a => a.active).length}</span></a>`;
  let cols: Html, row: (a: Account) => Html, total = '';
  if (tab === 'assets') {
    cols = html`<th>Name</th><th class="hide-s">Type</th><th class="r">Balance</th>`;
    row = a => html`<td class="desc"><span class="acct">${nameAvatar(a.name, 'sm')}<span class="nm">${a.name}</span></span></td><td class="hide-s neutral">${ROLE_LABEL[a.role] || a.role}</td><td class="amt">${ownAmt(a, (a.nat || a).balance, a.balance)}</td>`;
    const t = groupTotal(items, x => x.balance); total = t.text + ' total' + t.note;
  } else if (tab === 'cards') {
    cols = html`<th>Name</th><th class="hide-s">Payment due</th><th class="r">Owed</th>`;
    row = a => html`<td class="desc"><span class="acct">${nameAvatar(a.name, 'sm')}<span class="nm">${a.name}</span></span></td><td class="hide-s neutral">${a.paymentDate ? 'Day ' + parseIso(String(a.paymentDate).slice(0, 10)).getDate() + ' of the month' : '—'}</td><td class="amt">${(a.nat || a).balance < 0 ? ownAmt(a, -(a.nat || a).balance, -a.balance) : (a.nat || a).balance > 0 ? html`<span class="pos">Credit ${ownAmt(a, (a.nat || a).balance, a.balance)}</span>` : html`<span class="pos">Paid off</span>`}</td>`;
    const t = groupTotal(items, x => Math.max(0, -x.balance)); total = t.text + ' owed in total' + t.note;
  } else if (tab === 'liabilities') {
    cols = html`<th>Name</th><th class="hide-s">Paid off</th><th class="hide-s">Interest</th><th class="r">Remaining</th>`;
    row = a => { const pr = prog[a.id] || {}; return html`<td class="desc"><span class="acct">${nameAvatar(a.name, 'sm')}<span class="nm">${a.name}</span></span><div class="sub-s" style="text-transform:capitalize">${a.liabType}</div></td><td class="hide-s" style="min-width:200px">${pr.pct != null ? html`<div class="track" style="max-width:220px"><div class="fill good" style="width:${(a.debt ? pr.pct : 100).toFixed(1)}%"></div></div><div class="sub-s">${a.debt ? pr.pct.toFixed(0) + '% · ' + money0(pr.repaid) + ' of ' + money0(pr.borrowed) : 'Paid off'}</div>` : html`<span class="neutral">—</span>`}</td><td class="hide-s neutral">${num(a.interest) ? num(a.interest) + '% ' + a.interestPeriod : '—'}</td><td class="amt">${ownAmt(a, (a.nat || a).debt, a.debt)}</td>`; };
    const paid = items.reduce((t, a) => t + ((prog[a.id] || {}).interest || 0), 0);
    const t = groupTotal(items, x => x.debt); total = t.text + ' owed in total' + t.note + (paid >= 1 ? ' · ' + money0(paid) + ' interest paid so far' : '');
  } else {
    const used = items.filter(a => sums[a.id]).length, when = cur.all ? 'all time' : 'in ' + cur.label;
    cols = html`<th>Name</th><th class="r">${tab === 'expense' ? 'Spent' : 'Received'} ${cur.all ? 'all time' : 'in ' + cur.short}</th>`;
    row = a => html`<td class="desc"><span class="acct">${nameAvatar(a.name, 'sm')}<span class="nm">${a.name}</span></span></td><td class="amt">${sums[a.id] ? money(sums[a.id]) : html`<span class="neutral">—</span>`}</td>`;
    total = money(items.reduce((s, a) => s + (sums[a.id] || 0), 0)) + (tab === 'expense' ? ' spent at ' + used + ' of ' + items.length + ' payees ' : ' received from ' + used + ' of ' + items.length + ' income sources ') + when;
  }
  // A real Firefly grows one payee per merchant: past 50 the biggest are listed and the rest are one tap away
  const ranked = [...items].sort((a, b) => (sums[b.id] || 0) - (sums[a.id] || 0) || a.name.localeCompare(b.name));
  const capped = flow && ranked.length > 50 && r.q.all !== '1', listed = capped ? ranked.slice(0, 50) : ranked;
  const body = items.length ? html`<table class="tbl"><thead><tr>${cols}</tr></thead><tbody>${htmlList(listed.map(a => html`<tr class="click" tabindex="0" role="link" data-onclick="App.go('#/account/${a.id}')"${a.active ? '' : html` style="opacity:.5"`}>${row(a)}</tr>`))}</tbody></table>${capped ? html`<p class="sub-s" style="padding:12px 16px 4px">Showing the biggest 50. <a class="link" href="#/accounts?tab=${tab}&all=1">Show all ${ranked.length}</a></p>` : ''}` : html`<div class="center-empty">Nothing here yet.</div>`;
  paint(html`${head('Accounts', total, html`${flow ? monthNav() : ''}<button class="btn primary" data-onclick="App.accountForm(null,'${tab === 'assets' ? 'asset' : tab === 'cards' ? 'card' : tab === 'liabilities' ? 'liability' : tab}')">+ New account</button>`)}<div class="tabs">${tabLink('assets', 'Bank accounts')}${tabLink('cards', 'Credit cards')}${tabLink('liabilities', 'Loans & debts')}${tabLink('expense', 'Payees')}${tabLink('revenue', 'Income sources')}</div>${runwayHtml}<section class="panel flush">${body}</section>${inactiveCount ? html`<p style="margin-top:16px"><a class="link" href="${hashWith({ inactive: show ? '' : '1' })}">${show ? 'Hide' : 'Show'} ${inactiveCount} inactive</a></p>` : ''}`);
};
VIEWS.account = async (r, paint) => {
  if (!r.id) { location.replace('#/accounts'); return; }      // no account in the address: back to the list, not an error screen
  await lists();
  const accRes = await api('/accounts/' + r.id);
  const a = normAccount(accRes.data);
  // ?start=&end=: the dates a chart's bar covered (a month of a payee's year, a report's range)
  const dates = !r.at && /^\d{4}-\d\d-\d\d$/.test(r.q.start || '') && /^\d{4}-\d\d-\d\d$/.test(r.q.end || '') ? { start: r.q.start, end: r.q.end } : null;
  let range = dates ? 'dates' : ['month', 'year', 'all'].includes(r.q.range) ? r.q.range : (isLiab(a) ? 'all' : 'month');
  if (range === 'month' && S.all && !r.at) range = 'all';   // "All time" picked in the month selector
  const cur = monthRange(...viewYM(r));
  const datesLabel = dates ? (dates.start === dates.end ? fmtDate(dates.start) : fmtDay(dates.start) + ' – ' + fmtDate(dates.end)) : '';
  const period = dates ? { start: dates.start, end: dates.end, label: datesLabel, short: datesLabel }
    : range === 'month' ? { start: cur.start, end: cur.end, label: cur.label, short: cur.short }
    : range === 'year' ? { start: addDays(todayIso(), -365), end: todayIso(), label: 'the last 12 months', short: '12 mo' }
    : { label: 'all time', short: 'all time' };
  // A payee or income source also gets its last twelve months summed up (see payeePanel)
  const yearAgo = monthRange(today.getFullYear(), today.getMonth() - 11).start;
  const [txs, year] = await Promise.all([getAll('/accounts/' + r.id + '/transactions', period.start ? { start: period.start, end: period.end } : {}),
    isAsset(a) || isLiab(a) ? null : getAll('/accounts/' + r.id + '/transactions', { start: yearAgo, end: todayIso() }).catch(() => null)]);
  if (r.at) return;     // loading a month ahead
  const groups = txs.map(normGroup).sort((x, y) => String(y.date).localeCompare(String(x.date)));
  const kind = isCard(a) ? 'card' : isLiab(a) ? 'liability' : a.type;
  const own = isAsset(a) || isLiab(a);

  // One account: always its own currency, with the main-currency figure beside it
  const n = a.nat || a;
  const cm = (v: number) => moneyIn(v, own ? a.currency : '');
  const eq = a.nat
    ? html` ${fxEq(isLiab(a) ? a.debt : a.balance, a.unconv)}`
    : '';

  const headline = isCard(a)
    ? (n.balance < 0
        ? html`${cm(-n.balance)} owed${eq}`
        : n.balance > 0
          ? html`${cm(n.balance)} in credit${eq}`
          : 'Paid off')
    : isLiab(a)
      ? html`${cm(n.debt)} remaining${eq}`
      : own
        ? html`${cm(n.balance)}${eq}`
        : '';

  const signed = (g: Group, id: string) =>
    own
      ? g.splits.reduce((s, x) =>
          s + (x.source_id === id
            ? -nativeFor(x, a.currency)
            : x.destination_id === id
              ? nativeFor(x, a.currency)
              : 0), 0)
      : g.splits.reduce((s, x) =>
          s + (x.source_id === id
            ? -x.amount
            : x.destination_id === id
              ? x.amount
              : 0), 0);

  const inflow = groups.reduce(
    (s, g) => s + Math.max(0, signed(g, a.id)), 0
  );

  // For loans, borrowed principal should exclude interest charges.
  const outflow = isLiab(a)
    ? groups.flatMap(g => g.splits).reduce(
        (s, sp) =>
          s + (
            sp.source_id === a.id &&
            !(INTEREST_RE.test(sp.description) ||
              INTEREST_RE.test(sp.destination_name))
              ? nativeFor(sp, a.currency)
              : 0
          ), 0
      )
    : groups.reduce(
        (s, g) => s + Math.max(0, -signed(g, a.id)), 0
      );

  const subtitle = html`<span style="text-transform:capitalize">${
    isCard(a) ? 'Credit card'
      : isLiab(a) ? (a.liabType || 'Liability')
      : a.type === 'expense' ? 'Payee'
      : a.type === 'revenue' ? 'Income source'
      : (ROLE_LABEL[a.role] || 'Account')
  }</span>${a.active ? '' : ' · inactive'}${a.number ? ' · ' + a.number : ''}${
    isLiab(a)
      ? ((n.plan && n.plan.amount)
          ? ' · pays ' + planText(n.plan, a.currency)
          : html` · <button class="link" data-onclick="App.accountForm('${a.id}','liability')">set a monthly payment</button>`)
      : ''
  }`;

  const PER = 50, pages = Math.max(1, Math.ceil(groups.length / PER));
  const shown = groups.slice(0, PER);
  if (paint.live) S.feed = { next: 2, pages, opts: { accountId: own ? a.id : '' }, more: async n => groups.slice((n - 1) * PER, n * PER) };
  const rangeBtn = (k: string, l: string) => html`<button type="button" class="${range === k ? 'on' : ''}" data-onclick="App.pickRange('${hashWith({ range: k, page: '', start: '', end: '' })}')">${l}</button>`;
  const owedStyle = isLiab(a) || isCard(a);
  paint(
    html`${backLink('#/accounts', 'Accounts')}${head(html`<span data-user-content>${a.name}</span>`, subtitle, html`${range === 'month' ? monthNav() : ''}${own ? html`<button class="btn" data-onclick="App.newTxFor('${a.id}')">+ Transaction</button>` : ''}${isAsset(a) || isLiab(a) ? html`<a class="btn" href="#/reconcile/${a.id}">Reconcile</a>` : ''}<button class="btn" data-onclick="App.accountForm('${a.id}','${kind}')">Edit</button>`)}<div class="seg" style="margin:-8px 0 20px">${rangeBtn('month', 'Month')}${rangeBtn('year', 'Last 12 months')}${rangeBtn('all', 'All time')}${dates ? html`<button type="button" class="on">${datesLabel}</button>` : ''}</div><div class="kpis">${own ? html`${kpi(owedStyle ? 'Balance' : 'Current balance', headline, null)}${kpi(html`${isLiab(a) ? 'Paid' : 'In'} · ${period.short}`, cm(inflow), null, 'pos')}${kpi(html`${isLiab(a) ? 'Borrowed' : 'Out'} · ${period.short}`, cm(outflow), null, 'neg')}`
      : html`${kpi(html`${a.type === 'revenue' ? 'Received' : 'Spent'} · ${period.short}`, money(a.type === 'revenue' ? outflow : inflow), null, a.type === 'revenue' ? 'pos' : 'neg')}`}${kpi('Transactions', groups.length, null)}</div>${year ? payeePanel(a, year.map(normGroup)) : ''}${own ? html`<section class="panel chart" style="margin-bottom:20px"><h2>${owedStyle && isLiab(a) ? 'Amount owed' : 'Balance'} · ${period.label}</h2><p class="lead">After each transaction</p>${balanceChart(groups, a, range)}</section>` : ''}${stripPlan(a.notes) ? html`<section class="panel" style="margin-bottom:20px"><h2>Notes</h2><p style="margin:8px 0 0;white-space:pre-wrap">${stripPlan(a.notes)}</p></section>` : ''}<section class="panel flush">${txRows(shown, { accountId: own ? a.id : '', empty: 'No transactions in ' + period.label + '.' })}${pages > 1 ? html`<div class="more" id="feedMore"><span class="spin"></span>Loading older transactions…</div>` : ''}</section>`);
};
/* ---------- A payee's (or income source's) year: monthly totals, how often, typical amount, categories ---------- */
export function payeeStats(groups: Group[], id: string, t: string) {
  const charges = groups.flatMap(g => g.splits.filter(s => s.destination_id === id || s.source_id === id).map(s => ({ d: String(s.date).slice(0, 10), amt: s.amount, cat: s.category, bill: s.bill_name, gid: g.id })))
    .sort((x, y) => x.d.localeCompare(y.d));
  const y = +t.slice(0, 4), m = +t.slice(5, 7) - 1;
  const months = [...Array(12)].map((_, i) => { const mr = monthRange(y, m - 11 + i); return { key: mr.start.slice(0, 7), label: mr.short, v: 0, end: isoDate(new Date(+mr.start.slice(0, 4), +mr.start.slice(5, 7), 0)) }; });
  const byKey = new Map(months.map(x => [x.key, x]));
  charges.forEach(c => { const mo = byKey.get(c.d.slice(0, 7)); if (mo) mo.v += c.amt; });
  const total = charges.reduce((s, c) => s + c.amt, 0), amts = charges.map(c => c.amt).sort((a, b) => a - b);
  const gaps = charges.slice(1).map((c, i) => daysBetween(charges[i].d, c.d)).sort((a, b) => a - b);
  const cats = new Map<string, number>(); charges.forEach(c => cats.set(c.cat || 'Uncategorized', (cats.get(c.cat || 'Uncategorized') || 0) + c.amt));
  return { charges, months, total, perMonth: total / Math.max(1, 12 - months.findIndex(x => x.v > 0)), typical: amts.length ? amts[Math.floor(amts.length / 2)] : 0,
    every: gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0, first: charges[0], last: charges[charges.length - 1],
    cats: [...cats].sort((a, b) => b[1] - a[1]), bill: charges.find(c => c.bill)?.bill || '' };
}
const howOften = (d: number) => d <= 1 ? 'about daily' : d <= 9 ? 'about every ' + d + ' days' : d <= 17 ? 'about every two weeks' : d <= 40 ? 'about monthly' : d <= 100 ? 'every few months' : 'now and then';
function payeePanel(a: Account, groups: Group[]) {
  const p = payeeStats(groups, a.id, todayIso()), inc = a.type === 'revenue';
  if (!p.charges.length) return html`<section class="panel" style="margin-bottom:20px"><h2>The last 12 months</h2>${emptyNote(html`Nothing ${inc ? 'received from' : 'spent at'} ${a.name} in the last year.`)}</section>`;
  const W = innerWidth < 600 ? 420 : 960, H = 130, pb = 22, max = Math.max(1, ...p.months.map(x => x.v)), bw = W / 12;
  const bars = htmlList(p.months.map((x, i) => { const h = (H - pb - 8) * x.v / max; return html`<g class="pt" data-tip="${x.label + ' · ' + money(x.v)}"${x.v ? html` data-go="${'#/account/' + a.id + '?start=' + x.key + '-01&end=' + x.end}"` : ''}><rect x="${(i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H - pb}" fill="transparent"/><rect x="${(i * bw + bw * .18).toFixed(1)}" y="${(H - pb - h).toFixed(1)}" width="${(bw * .64).toFixed(1)}" height="${Math.max(h, x.v ? 2 : 0).toFixed(1)}" rx="3" fill="${inc ? 'var(--good)' : 'var(--spend)'}" opacity="${i === 11 ? 1 : .7}"/><text x="${(i * bw + bw / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle">${W < 960 ? x.label.slice(0, 1) : x.label}</text></g>`; }));
  const stat = (label: string, v: unknown) => html`<div><div class="eyebrow">${label}</div><div class="num" style="font-size:18px">${v}</div></div>`;
  const cats = htmlList(p.cats.slice(0, 4).map(([c, v]) => html`<span class="chip">${c} · ${Math.round(v / p.total * 100)}%</span>`));
  return html`<section class="panel chart" style="margin-bottom:20px">${panelHead('The last 12 months', html`${p.charges.length} ${inc ? 'payment' : 'charge'}${p.charges.length === 1 ? '' : 's'}${p.charges.length > 2 ? ', ' + howOften(p.every) : ''} · last ${fmtDate(p.last.d)}${p.bill ? ' · bill: ' + p.bill : ''}`)}<div class="payee-stats">${stat(inc ? 'Received' : 'Spent', money0(p.total))}${stat('Per month', money0(p.perMonth))}${stat('Typical ' + (inc ? 'payment' : 'charge'), money(p.typical))}${stat('Since', fmtDate(p.first.d))}</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="By month" style="margin-top:16px">${bars}</svg>${cats ? html`<div style="margin-top:12px">${cats}</div>` : ''}</section>`;
}
function balanceChart(groups: Group[], a: Account, range: string) {
  const owed = isLiab(a);                       // loans read better as "amount owed" going down
  const pts: { d: string, v: number, desc: string, amt: number, gid: string }[] = [];
  groups.flatMap(g => g.splits.map(s => ({ s, d: String(s.date), gid: String(g.id) }))).sort((x, y) => x.d.localeCompare(y.d)).forEach(({ s, d, gid }) => {
    let after: number | null = null;
    if (s.source_id === a.id && s.sba != null) after = num(s.sba);
    else if (s.destination_id === a.id && s.dba != null) after = num(s.dba);
    if (after !== null) pts.push({ d, v: owed ? -after : after, desc: s.description, amt: s.source_id === a.id ? -nativeFor(s, a.currency) : nativeFor(s, a.currency), gid });
  });
  if (!pts.length) return emptyNote('No activity in this period.');
  const W = innerWidth < 600 ? 420 : 960, H = 190, pl = 6, pr = 6, pt = 26, pb = 26;
  const vals = pts.map(p => p.v), lo = Math.min(...vals, owed ? 0 : Infinity), hi = Math.max(...vals);
  const span = (hi - lo) || 1, n = pts.length, long = range && range !== 'month';
  const t0 = parseIso(pts[0].d.slice(0, 10)).getTime(), t1 = parseIso(pts[n - 1].d.slice(0, 10)).getTime();
  const x = (i: number) => n === 1 ? W / 2 : long && t1 > t0 ? pl + (W - pl - pr) * (parseIso(pts[i].d.slice(0, 10)).getTime() - t0) / (t1 - t0) : pl + (W - pl - pr) * i / (n - 1);
  const y = (v: number) => pt + (H - pt - pb) * (1 - (v - lo) / span);
  let path = '';
  pts.forEach((p, i) => { path += (i ? ' H' + x(i).toFixed(1) + ' V' : 'M' + x(i).toFixed(1) + ' ') + y(p.v).toFixed(1); });
  const tip = (p: { d: string, v: number, desc: string, amt: number, gid: string }) => { const ch = owed ? -p.amt : p.amt; return fmtDate(p.d) + '\n' + p.desc + '\n' + (ch > 0 ? '+' : '') + moneyIn(ch, a.currency) + '  →  ' + moneyIn(p.v, a.currency) + (owed ? ' owed' : ''); };
  const dots = htmlList(pts.map((p, i) => html`<g class="pt" data-tip="${tip(p)}" data-go="${'tx:' + p.gid}"><circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${n > 150 ? 6 : 11}" fill="transparent"/>${n <= 150 ? html`<circle class="dot" cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3.5" fill="var(--good)"/>` : ''}</g>`));
  const zero = lo < 0 && hi > 0 ? html`<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)" stroke-dasharray="4 4"/>` : '';
  const fd = long ? fmtDate : fmtDay;
  return html`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Balance over time">${zero}<path d="${path}" fill="none" stroke="var(--good)" stroke-width="2"/>${dots}<text x="${pl}" y="${H - 6}">${fd(pts[0].d)}</text><text x="${W - pr}" y="${H - 6}" text-anchor="end">${fd(pts[n - 1].d)}</text><text x="${pl}" y="14">${owed ? 'Highest owed ' : 'High '}${a.nat ? moneyIn(hi, a.currency) : money0(hi)}</text></svg>`;
}
async function accountForm(id: string | null, kind: string) {
  const L = await lists();
  const a = id ? (L.byId[id] || normAccount((await api('/accounts/' + id)).data)) : null;
  S.form = { kind: kind || 'asset', id, name: a ? a.name : '', direction: a ? a.direction : '' };
  const k = S.form.kind;
  const kinds = [['asset', 'Bank account'], ['card', 'Credit card'], ['liability', 'Loan or debt'], ['expense', 'Payee'], ['revenue', 'Income source']];
  let f = html`<form id="accForm" data-onsubmit="event.preventDefault();App.saveAccount()">`;
  if (!id) f = html`${f}<label>Kind of account<select id="a-kind" data-onchange="App.accountForm(null,this.value)">${htmlList(kinds.map(([v, l]) => opt(v, l, k)))}</select></label>`;
  f = html`${f}<label>Name<input type="text" id="a-name" value="${a ? a.name : ''}" required></label>`;
  if (k === 'asset' || k === 'card' || k === 'liability') {
    const mine = a ? a.currency || S.currency : S.currency, codes = L.currencies.filter(c => c.enabled || c.code === mine);
    if (codes.length > 1) f = html`${f}<label>Currency<select id="a-cur">${htmlList(codes.map(c => opt(c.code, c.code + ' · ' + c.name + (c.code === S.currency ? ' (main)' : ''), mine, 'user-content')))}</select></label><p class="hint">Balances show in this currency, with the ${S.currency} value at today’s rate beside them. Enable more currencies in Settings.</p>`;
  }
  if (k === 'asset') {
    f = html`${f}<label>Type<select id="a-role">${htmlList(['defaultAsset', 'savingAsset', 'sharedAsset', 'cashWalletAsset'].map(v => opt(v, ROLE_LABEL[v], a ? a.role : 'defaultAsset')))}</select></label>`;
    f = html`${f}<label>Account number (optional)<input type="text" id="a-number" value="${a ? a.number : ''}"></label>`;
    if (!id) f = html`${f}<div class="grid2"><label>Starting balance<input type="number" step="0.01" id="a-open" placeholder="0.00"></label><label>As of<input type="date" id="a-opendate" value="${todayIso()}"></label></div>`;
  } else if (k === 'card') {
    f = html`${f}<label>Payment due date<input type="date" id="a-paydate" value="${a && a.paymentDate ? String(a.paymentDate).slice(0, 10) : id ? '' : todayIso()}"${id ? '' : ' required'}></label><p class="hint">Only the day of the month matters.</p>`;
    if (!id) f = html`${f}<div class="grid2"><label>Amount owed now<input type="number" step="0.01" min="0" id="a-open" placeholder="0.00"></label><label>As of<input type="date" id="a-opendate" value="${todayIso()}"></label></div>`;
  } else if (k === 'liability') {
    f = html`${f}<label>Type<select id="a-ltype">${htmlList([['loan', 'Loan'], ['debt', 'Debt'], ['mortgage', 'Mortgage']].map(([v, l]) => opt(v, l, a ? a.liabType : 'loan')))}</select></label>`;
    if (!id) f = html`${f}<div class="grid2"><label>Amount you owe<input type="number" step="0.01" min="0.01" id="a-open" required></label><label>As of<input type="date" id="a-opendate" value="${todayIso()}" required></label></div>`;
    f = html`${f}<div class="grid2"><label>Interest %<input type="number" step="0.001" min="0" id="a-interest" value="${a ? num(a.interest) || '' : ''}" placeholder="0"></label><label>Per<select id="a-iperiod">${htmlList(['monthly', 'yearly', 'weekly', 'daily', 'quarterly', 'half-year'].map(v => opt(v, v, a ? a.interestPeriod || 'monthly' : 'monthly')))}</select></label></div>`;
    const pl: { amount?: number, day?: number | null, from?: string } = (a && (a.nat ? a.nat.plan : a.plan)) || {};      // as written in the notes, in the loan's own currency: this is saved back
    f = html`${f}<div class="grid2"><label>Monthly payment<input type="number" step="0.01" min="0" id="a-pamt" value="${pl.amount || ''}" placeholder="e.g. 500"></label><label>Due day of the month<input type="number" min="1" max="31" step="1" id="a-pday" value="${pl.day || ''}" placeholder="e.g. 30"></label></div><label>Paid from<select id="a-pfrom">${opt('', 'Not set', pl.from || '')}${htmlList(L.own.filter(x => !isLiab(x)).map(x => opt(x.name, x.name, pl.from || '', 'user-content')))}</select></label><p class="hint">Used by the Overview, Forecast and Loan planner. Saved in the loan’s notes in Firefly.</p>`;
  }
  if (id && (k === 'asset' || k === 'card' || k === 'liability')) {
    const open = (a!.nat || a!).opening, ob = k === 'asset' ? open : Math.abs(open);      // as Firefly has it, in the account's currency: this is saved back
    f = html`${f}<div class="grid2"><label>${k === 'asset' ? 'Opening balance' : 'Opening amount owed'}<input type="number" step="0.01" id="a-open" value="${open ? ob : ''}" placeholder="None"></label><label>Opening date<input type="date" id="a-opendate" value="${a!.openingDate ? String(a!.openingDate).slice(0, 10) : ''}"></label></div>`;
  }
  f = html`${f}<label>Website (for its logo)<input type="text" id="a-site" value="${a ? logoDomain(a.name) : ''}" placeholder="e.g. walmart.com" autocapitalize="off" spellcheck="false"></label><p class="hint">Guessed from the name. Clear it to show initials instead.</p>`;
  f = html`${f}<label>Notes<textarea id="a-notes" rows="3">${a ? (k === 'liability' ? stripPlan(a.notes) : a.notes) : ''}</textarea></label>`;
  if (id) f = html`${f}<label class="check"><input type="checkbox" id="a-active"${a!.active ? ' checked' : ''}> Active</label>`;
  if (id && (k === 'asset' || k === 'card' || k === 'liability')) f = html`${f}<label class="check"><input type="checkbox" id="a-networth"${a!.netWorth ? ' checked' : ''}> Include in net worth</label>`;
  f = html`${f}<button type="submit" hidden></button></form>`;
  openDrawer(id ? 'Edit account' : 'New account', f,
    html`${id ? html`<button class="btn danger" type="button" data-onclick="App.deleteAccount('${id}')">Delete</button>` : ''}<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="accSave" data-onclick="App.submit('accForm')">${id ? 'Save' : 'Create account'}</button>`);
}
async function saveAccount() {
  const { kind, id, name, direction } = S.form, v = (x: string) => el<Field>(x) ? el<Field>(x).value.trim() : '';
  const b: any = { name: v('a-name'), notes: v('a-notes') };
  if (!b.name) return formError('Give the account a name.');
  const site = v('a-site').toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
  if (site && !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,12}$/.test(site)) return formError('The website should look like walmart.com.');
  if (kind === 'asset') { b.type = 'asset'; b.account_role = v('a-role'); b.account_number = v('a-number'); }
  if (kind === 'card') { b.type = 'asset'; b.account_role = 'ccAsset'; b.credit_card_type = 'monthlyFull'; if (v('a-paydate')) b.monthly_payment_date = v('a-paydate'); }
  if (kind === 'liability') {
    b.type = 'liability'; b.liability_type = v('a-ltype');
    // Firefly: 'debit' is a debt you owe, 'credit' one owed to you. Money's loans are debts you owe; an edit keeps whatever
    // the account already has (some were saved as 'credit' before), so saving never flips it.
    if (!id) b.liability_direction = 'debit'; else if (direction) b.liability_direction = direction;
    b.interest = v('a-interest') || '0'; b.interest_period = v('a-iperiod');
    const day = parseInt(v('a-pday'), 10);
    if (v('a-pday') && !(day >= 1 && day <= 31)) return formError('The due day must be between 1 and 31.');
    b.notes = withPlan(b.notes, { amount: num(v('a-pamt')), day: day || null, from: v('a-pfrom') }, v('a-cur') || (id && S.lists && S.lists.byId[id] ? S.lists.byId[id].currency : ''));
  }
  if (kind === 'expense' || kind === 'revenue') b.type = kind;
  if (id && el('a-open') && v('a-open') !== '') {
    const amt = Math.abs(num(v('a-open')));
    b.opening_balance = String(kind === 'card' || kind === 'liability' ? -amt : num(v('a-open')));
    b.opening_balance_date = v('a-opendate') || todayIso();
  }
  if (!id && el('a-open') && v('a-open') !== '') {
    const amt = Math.abs(num(v('a-open')));
    // Credit-card and loan balances are stored in Firefly as negative numbers (money owed).
    b.opening_balance = String(kind === 'card' || kind === 'liability' ? -amt : num(v('a-open')));
    b.opening_balance_date = v('a-opendate') || todayIso();
  }
  const curSel = v('a-cur');
  if (!id) b.currency_code = curSel || S.currency;
  else if (curSel && curSel !== (S.lists && S.lists.byId[id] ? S.lists.byId[id].currency : curSel)) b.currency_code = curSel;
  if (id) { b.active = el<HTMLInputElement>('a-active').checked; if (el<HTMLInputElement>('a-networth')) b.include_net_worth = el<HTMLInputElement>('a-networth').checked; delete b.type; }
  await busy(el('accSave'), async () => {
    const res = id ? await api('/accounts/' + id, { method: 'PUT', body: b }) : await api('/accounts', { method: 'POST', body: b });
    setLogoSite(b.name, site, name);
    // Firefly leaves the opening balance in the account's old currency; saving puts it in the account's own
    const aid = id || (res && res.data ? String(res.data.id) : ''), code = b.currency_code || (id && S.lists && S.lists.byId[id] ? S.lists.byId[id].currency : '');
    if (aid && code && (kind === 'asset' || kind === 'card' || kind === 'liability')) {
      try {
        const fix = openingRepairs((await getAll('/accounts/' + aid + '/transactions', { type: 'opening_balance' })).map(normGroup), code);
        for (const f of fix) await api('/transactions/' + f.id, { method: 'PUT', body: f.body });
      } catch (e) { invalidate(); closeDrawer(); route(); return toast('Account saved, but its opening balance is still in the old currency: ' + (e as Error).message); }
    }
    invalidate(); closeDrawer(); toast(id ? 'Account saved' : 'Account created');
    if (!id && res && res.data) location.hash = '#/account/' + res.data.id; else route();
  });
}
async function deleteAccount(id: string) {
  if (!await confirmBox('Delete this account?', 'Firefly III will also delete every transaction that uses this account. This cannot be undone. To keep the history, uncheck "Active" instead.')) return;
  try { await api('/accounts/' + id, { method: 'DELETE' }); invalidate(); closeDrawer(); toast('Account deleted'); location.hash = '#/accounts'; }
  catch (e) { formError((e as Error).message); }
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  accountForm,
  saveAccount,
  deleteAccount,
  fundMonths,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
