import { Html, html, htmlList } from '../core/html';
import { api, getAll } from '../core/api';
import { busy } from '../core/auth';
import { type ApiData, App, approx, el, type Field, fmtDate, fmtDay, isoDate, leadDays, money, money0, moneyIn, monthOf, monthRange, nowMonth, num, parseIso, type Period, S, todayIso, viewYM, weekOrder } from '../core/base';
import { closeDrawer, formError, head, monthNav, openDrawer, opt, toast, emptyState, viewBtn, viewSwitch } from '../core/dom';
import { normGroup } from '../core/feed';
import { LS, addDays, daysBetween } from '../core/helpers';
import { invalidate, lists } from '../core/lists';
import { convertFromPrimary, convertToPrimary, inPrimary, isForeign } from '../core/fx';
import { billCurrencies, billPayload } from '../features/billform';
import { blankSplit, newTx, renderTxForm } from '../features/txform';
import { type BillItem, billPart, groupBills } from '../features/billparts';
import { VIEWS, hashWith, parseHash, route } from '../core/router';
import { billRises, type Charge, findRecurring } from '../features/subs';
import { auditSubs } from '../features/subaudit';
import { subAuditPanel } from '../features/subauditview';
import { kpi as kpiCard, emptyNote, panelHead } from '../core/ui';

/* ================= Bills ================= */
const FREQ: Record<string, [string, number]> = { daily: ['day', 30.44], weekly: ['week', 4.35], monthly: ['month', 1], quarterly: ['quarter', 1 / 3], 'half-year': ['6 months', 1 / 6], yearly: ['year', 1 / 12] };
// What a bill usually costs, in the main currency (a bill in another currency is converted, core/fx.ts), so the
// monthly total, Safe to spend and the forecast can add bills together
export const billAmount = (at: ApiData) => inPrimary(at.amount_avg != null ? num(at.amount_avg) : (num(at.amount_min) + num(at.amount_max)) / 2, at.currency_code);
/* A bill's due dates still to pay in `range`. Firefly lists pay_dates for the range asked for: every due date later than the
   latest payment in that range, and paid_dates: only the payments inside it. A bill is therefore asked for from before the period
   (billsFrom), so a payment made just before it arrives in paid_dates. Each payment then settles the due date it is paying for:
   the next one on or after it, when it falls in the nearer half of the cycle before that date (paid early, past or still to come). It can also list dates
   past the end of the range (a yearly bill's next date), so a page about one period keeps only the dates in it. */
export type Due = { date: string, state: 'open' | 'part' | 'paid', got: number, approx: boolean, payments: ApiData[] }
// What a payment covered, in the bill's currency: its own amount when that is the bill's currency, else its foreign amount when that is, else the
// amount converted at today's rate (approx: true). v is null when it can't be told (no rate): the link to the bill is then taken as it is.
export function billPayInfo(at: ApiData, p: ApiData): { v: number | null, approx: boolean } {
  if (p.amount == null || p.amount === '') return { v: null, approx: false };
  const B = String(at.currency_code || '').toUpperCase(), cur = String(p.currency_code || '').toUpperCase(), fc = String(p.foreign_currency_code || '').toUpperCase();
  if (B && fc === B && p.foreign_amount != null && num(p.foreign_amount) > 0) return { v: num(p.foreign_amount), approx: false };
  if (!B || !cur || cur === B) return { v: num(p.amount), approx: false };
  const prim = convertToPrimary(p.amount, cur), v = prim == null ? null : convertFromPrimary(prim, B);
  return { v, approx: v != null };
}
export const billPayAmount = (at: ApiData, p: ApiData): number | null => billPayInfo(at, p).v;
/* Every due date Firefly lists for a bill, with the payments that settle it. Each linked payment belongs to the due date whose half-cycle window it
   falls in (from half a cycle before the date to half a cycle before the next), so a payment made early counts for the date it was early for, and
   a bill paid in several parts has all of them on one date. A date is paid once the payments cover its lowest amount (within 10%, since that is
   the least the bill is expected to cost); a payment in another currency with no amount in the bill's own can't be checked, so its link counts. */
export function billDues(at: ApiData): Due[] {
  const dates = [...new Set<string>((at.pay_dates || []).map((d: unknown) => String(d).slice(0, 10)))].sort();
  const pays = (at.paid_dates || []).map((p: ApiData) => ({ p, d: String(p.date).slice(0, 10) }));
  const min = num(at.amount_min);
  return dates.map(d => {
    const lo = half(cycleStep(at, d, -1), d), hi = half(d, cycleStep(at, d, 1));
    const mine = pays.filter((x: { d: string }) => x.d >= lo && x.d < hi).map((x: { p: ApiData }) => x.p), infos = mine.map((p: ApiData) => billPayInfo(at, p)), amts = infos.map((i: { v: number | null }) => i.v);
    const got = amts.reduce((s: number, x: number | null) => s + (x || 0), 0);
    const state = !mine.length ? 'open' : amts.some((x: number | null) => x === null) || got >= min * 0.9 ? 'paid' : 'part';
    return { date: d, state, got, approx: infos.some((i: { approx: boolean }) => i.approx), payments: mine } as Due;
  });
}
const half = (a: string, b: string) => addDays(a, Math.floor(daysBetween(a, b) / 2));
const inRange = (d: string, range?: { start?: string, end?: string }) => (!range || !range.start || d >= range.start) && (!range || !range.end || d <= range.end);
/* A bill's due dates still to pay in `range`: Firefly lists the dates after the latest payment; those a payment already covers (paid early, or in parts) are left out. */
export const billDueDates = (at: ApiData, range?: { start?: string, end?: string }) => billDues(at).filter(x => x.state !== 'paid' && inRange(x.date, range)).map(x => x.date);
/* The due dates in `range` that payments have covered (the Dec 1 date a bill was paid for on Nov 28) */
export const billSettled = (at: ApiData, range: { start?: string, end?: string }) => billDues(at).filter(x => x.state === 'paid' && inRange(x.date, range));
/* Firefly lists about 32 due dates at most, so a daily or weekly bill runs out long before a long forecast does: carry on
   at the bill's own rhythm from the last one it listed */
export function billDatesTo(at: ApiData, to: string) {
  const dates = billDueDates(at, { end: to }), st = STEP[at.repeat_freq], end = at.end_date ? String(at.end_date).slice(0, 10) : '';
  if (dates.length < 28 || !st || st[0]) return dates;
  const step = st[1] * ((at.skip || 0) + 1);
  for (let d = addDays(dates[dates.length - 1], step); d <= to && (!end || d <= end); d = addDays(d, step)) dates.push(d);
  return dates;
}
/* The payments inside a period (Firefly's paid_dates may reach back before it, see billsFrom) */
export const billPaidIn = (at: ApiData, range: { start: string, end: string }) =>
  (at.paid_dates || []).filter((p: ApiData) => { const d = String(p.date).slice(0, 10); return d >= range.start && d <= range.end; });
function cycleStep(at: ApiData, d: string, dir: 1 | -1): string {
  const st = STEP[at.repeat_freq], k = ((at.skip || 0) + 1) * dir;
  if (!st) return d;
  const [mo, dd] = st;
  if (!mo) return addDays(d, dd * k);
  const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + mo * k, day = +d.slice(8, 10);
  return isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12));
}
/* The next date a bill is due on or after `from`. Firefly doesn't always send next_expected_match, and pay_dates only covers the range asked
   for, so the date is worked out from the bill's own schedule (first date, how often, how many to skip) when neither has one. null when the bill has ended. */
const STEP: Record<string, [number, number]> = { daily: [0, 1], weekly: [0, 7], monthly: [1, 0], quarterly: [3, 0], 'half-year': [6, 0], yearly: [12, 0] };
export function nextBillDate(at: ApiData, from: string): string | null {
  const end = at.end_date ? String(at.end_date).slice(0, 10) : '', listed = [...billDueDates(at), at.next_expected_match ? String(at.next_expected_match).slice(0, 10) : ''].filter(d => d >= from).sort()[0];
  const first = at.date ? String(at.date).slice(0, 10) : '', st = STEP[at.repeat_freq];
  let next = listed || '';
  if (!next && first && st) {
    const k = (at.skip || 0) + 1, [mo, dd] = st, y0 = +first.slice(0, 4), m0 = +first.slice(5, 7) - 1, d0 = +first.slice(8, 10);
    for (let i = 0; i < 2000 && !next; i++) {
      let d: string;
      if (mo) { const mm = m0 + mo * k * i, last = new Date(y0, mm + 1, 0).getDate(), t = new Date(y0, mm, Math.min(d0, last), 12); d = isoDate(t); }
      else d = addDays(first, dd * k * i);
      if (d >= from) next = d;
      if (end && d > end) break;
    }
  }
  return next && (!end || next <= end) ? next : null;
}
// Bills are asked for from 45 days before the month starts: a payment made just before it then still comes back (as paid_dates) and
// settles the due date it was for, and one due earlier and not paid yet is still listed as overdue
export const billsFrom = (day: string) => addDays(day.slice(0, 8) + '01', -45);
/* An unpaid due date from before the month that's already past: it is carried into the month's list as overdue */
export const carriedDue = (at: ApiData, cur: { start: string }, t: string) => billDueDates(at).find(d => d < cur.start && d < t) || '';
/* A bill belongs in a month's list when it has a due date or a payment in it, or an earlier date still unpaid. The rest is "not due this month" */
export function billScope(bills: ApiData[], cur: { start: string, end: string }, t: string) {
  const due: ApiData[] = [], rest: ApiData[] = [];
  const inMonth = (b: ApiData) => { const at = b.attributes; return at.active !== false && !!(billDueDates(at, cur).length || billPaidIn(at, cur).length || billSettled(at, cur).length || carriedDue(at, cur, t)); };
  // The parts of a split bill stay together: all of them are in the month's list when any one is
  groupBills(bills).forEach(i => (i.parts.some(inMonth) ? due : rest).push(...i.parts));
  return { due, rest };
}
VIEWS.bills = async (r, paint) => {
  await lists();
  // Bills are a schedule, so All time shows this month's due and paid status
  const cur = S.all && !r.at ? monthRange(...nowMonth()) : monthRange(...viewYM(r));
  const bills = await getAll('/bills', { start: billsFrom(cur.start), end: cur.end });
  if (r.at) return;     // loading a month ahead
  const active = bills.filter(b => b.attributes.active !== false && !(b.attributes.end_date && String(b.attributes.end_date).slice(0, 10) < todayIso()));
  const monthly = active.reduce((s, b) => s + billAmount(b.attributes) * (FREQ[b.attributes.repeat_freq] || ['', 1])[1] / ((b.attributes.skip || 0) + 1), 0);
  const grp = (b: ApiData) => b.attributes.object_group_title || '';
  const t = todayIso(), showAll = S.all || !!LS.get('billsAll', false), { due: dueNow, rest } = billScope(bills, cur, t);
  const list = showAll ? bills : dueNow;
  // Where a bill stands in the month: its next unpaid date, and whether payments (even early ones for a date in the month) have covered it
  const info = (b: ApiData) => {
    const at = b.attributes, dues = billDues(at).filter(x => x.state !== 'paid' && inRange(x.date, cur)), settled = billSettled(at, cur), paidN = billPaidIn(at, cur).length;
    const due = dues[0] ? dues[0].date : (paidN || settled.length ? '' : carriedDue(at, cur, t));
    return { b, at, dues, paidN, due, approx: !!dues[0] && dues[0].approx, paid: (paidN || settled.length) && !due ? paidN || settled.length : 0, early: !paidN && !!settled.length, got: dues[0] && dues[0].state === 'part' ? dues[0].got : 0 };
  };
  type Info = ReturnType<typeof info>;
  const statusOf = (x: Info, parts = 0) => {
    const { at, dues, paidN, due, paid, early, got, approx: ap } = x, bc = String(at.currency_code || '');
    const tail = parts ? html` <span class="sub-s">· ${parts} parts</span>` : '';
    return at.active === false ? html`<span class="chip">Inactive</span>` : paid ? html`<span class="chip good">${early ? 'Paid early' : 'Paid this month'}</span>${tail}` :
      due ? html`${due < t ? html`<span class="chip bad">Overdue since ${fmtDay(due)}</span>` : html`<span class="chip warn">Due ${fmtDay(due)}</span>`}${got ? html` <span class="sub-s">${ap ? '≈ ' : ''}${moneyIn(got, bc)} of ${moneyIn(num(at.amount_min), bc)} paid</span>` : paidN ? html` <span class="sub-s">${paidN} of ${paidN + dues.length} paid</span>` : ''}${tail}` : (next => html`<span class="chip">${next ? 'Next ' + fmtDate(next) : at.end_date && String(at.end_date).slice(0, 10) < t ? 'Ended' : 'Next —'}</span>${tail}`)(nextBillDate(at, cur.start > t ? cur.start : t));
  };
  const amtOf = (at: ApiData) => {
    const fc = isForeign(at.currency_code) ? String(at.currency_code) : '';
    return fc ? moneyIn(num(at.amount_min), fc) + (num(at.amount_min) === num(at.amount_max) ? '' : '–' + moneyIn(num(at.amount_max), fc)) + ' · ' + approx(billAmount(at)) : num(at.amount_min) === num(at.amount_max) ? money(num(at.amount_min)) : money0(num(at.amount_min)) + '–' + money0(num(at.amount_max));
  };
  const everyOf = (at: ApiData) => { const f = FREQ[at.repeat_freq] || [at.repeat_freq, 1]; return at.skip ? 'Every ' + (at.skip + 1) + ' ' + f[0] + 's' : 'Every ' + f[0]; };
  const rowOf = (x: Info, part = false, key = '') => {
    const { b, at, paid } = x, status = statusOf(x);
    return html`<tr${at.active === false ? html` style="opacity:.5"` : ''}${part ? html` class="bill-part" data-parts="${key}" hidden` : ''}><td><a class="desc" href="#/transactions?bill=${b.id}" style="text-decoration:none">${at.name}</a><div class="sub-s">${everyOf(at)}${billEnds(at)}</div><div class="show-s">${status}</div></td><td class="hide-s">${status}</td><td class="amt">${amtOf(at)}</td><td class="act">${at.active !== false && !paid ? html`<button class="btn small primary" data-onclick="App.billPay('${b.id}')">Pay now</button> ` : ''}<button class="btn small" data-onclick="App.billForm('${b.id}')">Edit</button></td></tr>`;
  };
  // A bill split into parts is one row: the total, the earliest unpaid date and how many parts are paid. It opens in place to the parts, each with its own Pay now and Edit.
  const groupRow = (item: BillItem) => {
    const xs = item.parts.map(info), live = xs.filter(x => x.at.active !== false), open = live.filter(x => !x.paid), pending = open.filter(x => x.due).sort((a, c) => a.due.localeCompare(c.due)), n = xs.length;
    const total = xs.reduce((s, x) => s + billAmount(x.at), 0), paidParts = live.filter(x => x.paid).length, lead = pending[0] || open[0] || xs[0];
    const status = !live.length ? html`<span class="chip">Inactive</span>` : !open.length ? html`<span class="chip good">${xs.every(x => x.early) ? 'Paid early' : 'Paid this month'}</span> <span class="sub-s">· ${n} parts</span>` :
      pending.length ? html`${pending[0].due < t ? html`<span class="chip bad">Overdue since ${fmtDay(pending[0].due)}</span>` : html`<span class="chip warn">Due ${fmtDay(pending[0].due)}</span>`} <span class="sub-s">${paidParts ? paidParts + ' of ' + n + ' paid' : n + ' parts'}</span>` : statusOf(lead, n);
    const pay = pending.map(x => x.b.id), same = new Set(xs.map(x => x.at.currency_code)).size === 1;
    const money$ = same && !isForeign(xs[0].at.currency_code) ? money(total) : approx(total);
    const heading = html`<tr><td><button type="button" class="link desc bill-parts-toggle" aria-expanded="false" data-onclick="App.billParts('${item.key}', this)">${item.name}<span class="chev" aria-hidden="true"> ›</span></button><div class="sub-s">${everyOf(xs[0].at)} · ${n} parts</div><div class="show-s">${status}</div></td><td class="hide-s">${status}</td><td class="amt">${money$}</td><td class="act">${pay.length ? html`<button class="btn small primary" data-onclick="App.billPayAll('${pay.join(',')}')">${pay.length > 1 ? 'Pay all' : 'Pay now'}</button> ` : ''}<button class="btn small" data-onclick="App.billParts('${item.key}', this)">Parts</button></td></tr>`;
    return html`${heading}${htmlList(xs.map(x => rowOf(x, true, item.key)))}`;
  };
  const rowsOf = (items: ApiData[]) => {
    const earliest = (i: BillItem) => i.parts.map(p => info(p)).map(x => x.due).filter(Boolean).sort()[0] || '9';
    const gs = groupBills(items).sort((a, c) => grp(a.parts[0]).localeCompare(grp(c.parts[0])) || earliest(a).localeCompare(earliest(c)));
    return htmlList(gs.map((g, i) => {
      const heading = grp(g.parts[0]) && (i === 0 || grp(gs[i - 1].parts[0]) !== grp(g.parts[0])) ? html`<tr><td colspan="4" class="eyebrow" style="padding-top:20px">${grp(g.parts[0])}</td></tr>` : '';
      return html`${heading}${g.parts.length > 1 ? groupRow(g) : rowOf(info(g.parts[0]))}`;
    }));
  };
  // What isn't due this month stays one row away, with its count, in the same table so the columns line up
  const restRows = !showAll && rest.length ? html`<tbody><tr class="bills-more"><td colspan="4"><button type="button" aria-expanded="false" data-onclick="App.billsRest(this)">Not due this month <span class="chip">${rest.length}</span></button></td></tr></tbody><tbody class="bills-rest" hidden>${rowsOf(rest)}</tbody>` : '';
  const table = (items: ApiData[]) => html`<table class="tbl bills-tbl">${items.length ? html`<thead><tr><th>Bill</th><th class="hide-s">${S.all ? 'This month’s status' : cur.label}</th><th class="r">Amount</th><th></th></tr></thead><tbody>${rowsOf(items)}</tbody>` : ''}${restRows}</table>`;
  const rows = list.length;
  S.billCache = Object.fromEntries(bills.map(b => [String(b.id), b.attributes]));
  const cal = (r.q.view || LS.get('billsView', 'list')) === 'calendar' && bills.length;
  const sw = bills.length ? viewSwitch('View', html`${viewBtn(!cal, 'viewlist', 'List', html`data-onclick="App.billsView('list')"`)}${viewBtn(!!cal, 'viewcal', 'Calendar', html`data-onclick="App.billsView('calendar')"`)}`) : '';
  paint(html`${head('Bills', 'About ' + money0(monthly) + ' a month across ' + active.length + ' active bill' + (active.length === 1 ? '' : 's'), html`${monthNav()}<button class="btn primary" data-onclick="App.billForm()">+ New bill</button>`, sw)}${bills.length && !cal && !S.all ? html`<label class="check" style="margin:-8px 0 20px"><input type="checkbox" aria-label="Show all bills"${showAll ? ' checked' : ''} data-onchange="App.billsAll(this.checked)"> Show all bills</label>` : ''}${cal ? billCalendar(bills, cur) : html`<section class="panel flush">${bills.length ? html`${rows ? '' : emptyNote(html`Nothing due in ${cur.label}.`)}${table(list)}`
      : emptyState('bills', 'No bills yet', 'Add rent, subscriptions or insurance and Money shows what is due next and keeps your safe-to-spend honest.', html`<button class="btn primary" data-onclick="App.billForm()">+ New bill</button>`)}</section>`}<div id="subsBox"></div><p class="sub-s" style="margin-top:16px">Firefly marks a bill paid when a transaction is linked to it — pick the bill in the transaction form, or let your rules do it.</p>`);
  const tok = S.tok;
  // The page may still be animating in when the answer arrives, so wait a moment for the box to exist
  const put = (markup: Html | string, n = 0) => {
    if (tok !== S.tok || parseHash().name !== 'bills') return;
    const box = el('subsBox');
    if (box) box.innerHTML = String(markup); else if (n < 40) setTimeout(() => put(markup, n + 1), 50);
  };
  subsPanel(bills).then(m => put(m)).catch(() => {});
};

/* ---------- Calendar: the month's bills on the days they're due or were paid ---------- */
// Firefly gives each bill the charges that paid it in the month (paid_dates) and its due dates still unpaid (pay_dates,
// which never include the paid ones). Those are still due, or overdue once the day has passed. Only the month's own dates count.
type BillState = 'paid' | 'due' | 'late';
export type BillDay = { id: string, name: string, amt: number, state: BillState, gid?: string, key?: string, n?: number };
export function billDays(bills: ApiData[], t: string, range: { start: string, end: string }) {
  const days: Record<string, BillDay[]> = {}, sum = { paid: 0, due: 0, late: 0 };
  const keyOf: Record<string, BillItem> = {};
  groupBills(bills).forEach(i => i.parts.forEach(p => { keyOf[String(p.id)] = i; }));
  bills.filter(b => b.attributes.active !== false).forEach(b => {
    const at = b.attributes, amt = billAmount(at), paid = at.paid_dates || [], item = keyOf[String(b.id)], split = item && item.parts.length > 1;
    // What a payment covered: its own amount in the bill's currency. One in another currency with no such amount takes what is left of the bill's amount on its date.
    const toP = (v: number | null) => (v == null ? null : inPrimary(v, at.currency_code)), share = new Map<ApiData, number>();
    billDues(at).forEach(x => { const known = x.payments.map(p => toP(billPayAmount(at, p))), rest = x.payments.filter((_p: ApiData, i: number) => known[i] === null);
      const left = Math.max(0, amt - known.reduce((s: number, v: number | null) => s + (v || 0), 0)); rest.forEach((p: ApiData) => share.set(p, left / rest.length)); });
    const put = (d: string, x: { state: BillState, gid?: string }, a: number) => {
      const list = (days[d] = days[d] || []), same = list.find(y => y.state === x.state && y.key === (item ? item.key : String(b.id)));
      sum[x.state] += a;
      if (same) { same.amt += a; same.n = (same.n || 1) + (split ? 1 : 0); return; }
      list.push({ id: String(b.id), name: split ? item.name : at.name, amt: a, key: item ? item.key : String(b.id), n: 1, ...x });
    };
    paid.filter((p: ApiData) => { const d = String(p.date).slice(0, 10); return d >= range.start && d <= range.end; })
      .forEach((p: ApiData) => { const own = toP(billPayAmount(at, p)); put(String(p.date).slice(0, 10), { state: 'paid', gid: String(p.transaction_group_id || '') }, own != null ? own : share.has(p) ? share.get(p)! : amt); });
    billDueDates(at, range).forEach(d => put(d, { state: d < t ? 'late' : 'due' }, amt));
  });
  Object.values(days).forEach(list => list.sort((a, b) => a.name.localeCompare(b.name)));
  return { days, sum };
}
const CAL_STATE: Record<string, string[]> = { paid: ['good', 'Paid'], due: ['warn', 'Due'], late: ['bad', 'Overdue'] };
function billCalendar(bills: ApiData[], cur: Period) {
  const t = todayIso(), { days, sum } = billDays(bills, t, cur);
  // A paid bill opens the charge that paid it; one still due opens the bill
  const pill = (x: BillDay) => {
    const cls = 'bpill ' + CAL_STATE[x.state][0], tip = x.name + (x.n! > 1 ? ' (' + x.n + ' parts)' : '') + ' · ' + CAL_STATE[x.state][1] + ' · ' + money(x.amt), inner = html`<span class="nm">${x.name}</span><span class="num">${money0(x.amt)}</span>`;
    return x.gid ? html`<button type="button" class="${cls}" title="${tip}" data-onclick="App.editTx('${x.gid}')">${inner}</button>` : html`<button type="button" class="${cls}" title="${tip}" data-onclick="App.billForm('${x.id}')">${inner}</button>`;
  };
  const row = (x: BillDay) => {
    const inner = html`<span class="name">${x.name}${x.n! > 1 ? ' · ' + x.n + ' parts' : ''} <span class="chip ${CAL_STATE[x.state][0]}">${CAL_STATE[x.state][1]}</span></span><span class="num">${money(x.amt)}</span>`;
    return x.gid ? html`<button type="button" class="row" data-onclick="App.editTx('${x.gid}')">${inner}</button>` : html`<button type="button" class="row" data-onclick="App.billForm('${x.id}')">${inner}</button>`;
  };
  // The month's own days, from where it starts (a month can start on any day, see cycleDay) to where it ends
  const lead = leadDays(parseIso(cur.start)), n = daysBetween(cur.start, cur.end) + 1;
  const cells: Html[] = [];
  for (let i = 0; i < lead; i++) cells.push(html`<div class="bcal-day pad"></div>`);
  for (let i = 0; i < n; i++) {
    const iso = addDays(cur.start, i), list = days[iso] || [], d = +iso.slice(8, 10);
    cells.push(html`<div class="bcal-day${iso === t ? ' today' : ''}${iso < t ? ' past' : ''}"><span class="d">${d}</span>${htmlList(list.map(pill))}</div>`);
  }
  // On a phone the grid is too narrow for names, so the same month shows as a list of days
  const agenda = htmlList(Object.keys(days).sort().map(d => html`<div class="bcal-agenda-day"><div class="eyebrow">${fmtDay(d)}${d === t ? ' · today' : ''}</div>${htmlList(days[d].map(row))}</div>`));
  const kpi = (label: string, v: number, cls = '') => kpiCard(label, money0(v), null, cls);
  return html`<div class="kpis">${kpi('Paid', sum.paid, 'pos')}${kpi('Still due', sum.due)}${sum.late ? kpi('Overdue', sum.late, 'neg') : ''}</div><section class="panel bcal"><div class="bcal-dow">${htmlList(weekOrder(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map(d => html`<span>${d}</span>`))}</div><div class="bcal-grid">${htmlList(cells)}</div></section><section class="panel bcal-agenda">${agenda ? html`<div class="list">${agenda}</div>` : html`${emptyNote(html`Nothing due in ${cur.label}.`)}`}</section><p class="sub-s" style="margin-top:12px">Amounts are each bill’s expected amount. Tap a paid bill to open the charge that paid it.</p>`;
}
function billsRest(b: HTMLElement) { const open = b.getAttribute('aria-expanded') !== 'true', body = b.closest('table')!.querySelector('.bills-rest'); b.setAttribute('aria-expanded', String(open)); if (body) (body as HTMLElement).hidden = !open; }
function billsAll(on: boolean) { LS.set('billsAll', !!on); route(); }
function billsView(v: string) { LS.set('billsView', v); location.hash = hashWith({ view: v }); }

/* ---------- Subscriptions that aren't bills yet, and bills whose price went up ---------- */
// Looks through the last 13 months of spending. The months that have ended are one request that stays saved
// (see settled() in api.ts), so only this month is fetched again each time.
// The last 13 months of spending, as two requests: the months that have ended (saved for a day) and this month.
// The forecast asks for the same two, to see which account pays each bill.
export async function recentSpending() {
  const t = todayIso(), m0 = t.slice(0, 8) + '01', [y, m] = monthOf(parseIso(m0)), from = monthRange(y, m - 13).start;
  return (await Promise.all([getAll('/transactions', { start: from, end: addDays(m0, -1), type: 'withdrawal' }), getAll('/transactions', { start: m0, end: t, type: 'withdrawal' })])).flat().map(normGroup);
}
// The past year's withdrawals as plain charges (the subscription audit on Overview asks for the same)
export async function subCharges(): Promise<Charge[]> {
  const gs = await recentSpending();
  return gs.flatMap(g => g.splits.filter(x => x.type === 'withdrawal').map(x => ({ date: x.date, amount: x.amount, payeeId: x.destination_id, payee: x.destination_name, billId: x.bill_id })));
}
async function subsPanel(bills: ApiData[]) {
  const charges = await subCharges();
  const hidden = new Set(LS.get('subsHidden', [])), names = new Set(bills.map(b => String(b.attributes.name).trim().toLowerCase()));
  const found = findRecurring(charges, todayIso()).filter(r => !hidden.has(r.payeeId) && !names.has(r.payee.trim().toLowerCase()));
  const rises = billRises(charges, bills.filter(b => b.attributes.active !== false && !isForeign(b.attributes.currency_code)).map(b => ({ id: String(b.id), max: num(b.attributes.amount_max) })));
  S.subs = found; S.billRises = rises;
  const riseRows = htmlList(Object.entries(rises).map(([id, r]) => {
    const at = (S.billCache || {})[id] || {};
    return html`<div class="row"><span class="name">${at.name}<br><span class="sub-s">Last charge ${money(r.last)} on ${fmtDay(r.date)}, above the bill’s ${money(num(at.amount_max))}</span></span><button class="btn small" data-onclick="App.billRaise('${id}')">Update to ${money(r.last)}</button></div>`;
  }));
  const subRows = htmlList(found.map((r, i) => html`<div class="row"><span class="name">${r.payee}${r.rose ? html` <span class="chip warn">Up from ${money(r.rose.from)}</span>` : ''}<br><span class="sub-s">${r.min === r.max ? money(r.amount) : 'About ' + money(r.amount)} every ${r.every} · ${r.count} charges · last ${fmtDay(r.last)}, next around ${fmtDay(r.next)}</span></span><span style="display:flex;gap:8px;flex:none"><button class="btn small" data-onclick="App.subIgnore(${i})">Not a bill</button><button class="btn small primary" data-onclick="App.subAdd(${i})">Add as bill</button></span></div>`));
  return html`${subAuditPanel(auditSubs(charges, todayIso()))}${riseRows ? html`<section class="panel" style="margin-top:20px">${panelHead('Prices that went up', 'These bills were charged more than their highest amount')}<div class="list">${riseRows}</div></section>` : ''}${subRows ? html`<section class="panel" style="margin-top:20px">${panelHead('Looks like a bill', 'Charges that repeat on a schedule but aren’t bills yet. As bills they show up in Coming up and in the safe-to-spend forecast.')}<div class="list">${subRows}</div></section>` : ''}`;
}
function subAdd(i: number) {
  const r = S.subs && S.subs[i]; if (!r) return;
  billForm('', { name: r.payee, amount_min: r.min, amount_max: r.max, date: r.next, repeat_freq: r.freq, skip: r.skip, object_group_title: 'Subscriptions', payee: r.payee, since: r.last });
}
function subIgnore(i: number) {
  const r = S.subs && S.subs[i]; if (!r) return;
  LS.set('subsHidden', [...new Set([...LS.get('subsHidden', []), r.payeeId])]);
  toast(r.payee + ' won’t be suggested again'); route();
}
async function billRaise(id: string) {
  const at = (S.billCache || {})[id], r = (S.billRises || {})[id]; if (!at || !r) return;
  const fixed = num(at.amount_min) === num(at.amount_max);
  try {
    await api('/bills/' + id, { method: 'PUT', body: { amount_max: String(r.last), ...(fixed ? { amount_min: String(r.last) } : {}) } });
    invalidate(); toast(at.name + ' updated to ' + money(r.last)); route();
  } catch (e) { toast((e as Error).message); }
}
// A rule that links the payee's future charges (and, run once now, the past year's) to the new bill
async function billRule(name: string, payee: string) {
  const groups = await getAll('/rule-groups');
  let g = groups.find(x => x.attributes.title === 'Bill rules');
  if (!g) g = (await api('/rule-groups', { method: 'POST', body: { title: 'Bill rules', description: 'Created by Money when a bill is added from a repeating charge.', active: true } })).data;
  const one = (o: { type: string, value: string }) => ({ ...o, active: true, stop_processing: false });
  const res = await api('/rules', { method: 'POST', body: { title: payee + ' → bill ' + name, rule_group_id: String(g.id), trigger: 'store-journal', strict: true, stop_processing: false, active: true,
    triggers: [one({ type: 'destination_account_is', value: payee }), one({ type: 'transaction_type', value: 'withdrawal' })], actions: [one({ type: 'link_to_bill', value: name })] } });
  if (res && res.data) await api('/rules/' + res.data.id + '/trigger', { method: 'POST', params: { start: addDays(todayIso(), -400), end: todayIso() } }).catch(() => {});
}
// pre: values for a new bill (from a repeating charge), with the payee to link it to
// "Ends Mar 1" / "Ended Mar 1", and the date to renew or cancel by, for a bill with a contract
export function billEnds(at: ApiData) {
  const e = at.end_date ? String(at.end_date).slice(0, 10) : '', x = at.extension_date ? String(at.extension_date).slice(0, 10) : '', t = todayIso();
  return (e ? ' · ' + (e < t ? 'Ended ' : 'Ends ') + fmtDate(e) : '') + (x && (!e || e >= t) && x >= t ? ' · Renew or cancel by ' + fmtDate(x) : '');
}
async function billForm(id?: string, pre?: ApiData) {
  const at = id ? (S.billCache || {})[id] : pre || null;
  S.form = { id, payee: !id && pre ? pre.payee : '' };
  const L = await lists().catch(() => null), cur = String(at && at.currency_code || S.currency), codes = L ? billCurrencies(L.currencies, cur) : [];
  S.form.cur0 = cur;
  const curBox = codes.length > 1 ? html`<label>Currency<select id="bl-cur" data-onchange="App.billCur()">${htmlList(codes.map(c => opt(c.code, c.code + ' · ' + c.name + (c.code === S.currency ? ' (main)' : ''), cur, 'user-content')))}</select></label><p class="hint" id="bl-curnote">${htmlList(curNote(cur, cur).map(x => html`<span>${x}</span> `))}</p>` : '';
  openDrawer(id ? 'Edit bill' : 'New bill',
    html`<form id="billForm" data-onsubmit="event.preventDefault();App.saveBill()"><label>Name<input type="text" id="bl-name" value="${at ? at.name : ''}" required></label>${curBox}<div class="grid2"><label>Lowest amount<span class="sub-s" id="bl-minc">${amtCode(cur)}</span><input type="number" step="0.01" min="0" id="bl-min" value="${at ? num(at.amount_min) : ''}" required></label><label>Highest amount<span class="sub-s" id="bl-maxc">${amtCode(cur)}</span><input type="number" step="0.01" min="0" id="bl-max" value="${at ? num(at.amount_max) : ''}" required></label></div><p class="hint">Use the same number twice for a fixed amount.</p><label>${id ? 'First due date' : 'Next due date'}<input type="date" id="bl-date" value="${at ? String(at.date).slice(0, 10) : todayIso()}" required></label><div class="grid2"><label>Repeats<select id="bl-freq">${htmlList(Object.keys(FREQ).map(k => opt(k, k === 'half-year' ? 'every 6 months' : k, at ? at.repeat_freq : 'monthly')))}</select></label><label>Skip<input type="number" min="0" step="1" id="bl-skip" value="${at ? at.skip || 0 : 0}"></label></div><p class="hint">Skip 1 with “monthly” means every other month.</p><div class="grid2"><label>Ends on (optional)<input type="date" id="bl-end" value="${at && at.end_date ? String(at.end_date).slice(0, 10) : ''}"></label><label>Renew or cancel by (optional)<input type="date" id="bl-ext" value="${at && at.extension_date ? String(at.extension_date).slice(0, 10) : ''}"></label></div><p class="hint">For a contract or trial: after the end date Firefly stops expecting the bill. The second date is a reminder to renew or cancel.</p><label>Group (optional)<input type="text" id="bl-group" list="dl-groups" value="${at ? at.object_group_title || '' : ''}" placeholder="e.g. Housing, Subscriptions"></label><datalist id="dl-groups">${htmlList([...new Set(Object.values<any>(S.billCache || {}).map(x => x.object_group_title).filter(Boolean))].map(g => html`<option value="${g}">`))}</datalist><label>Notes<textarea id="bl-notes" rows="3">${at ? at.notes || '' : ''}</textarea></label><label class="check"><input type="checkbox" id="bl-active"${!at || at.active !== false ? ' checked' : ''}> Active</label>${S.form.payee ? html`<label class="check"><input type="checkbox" id="bl-rule" checked> Link charges from ${S.form.payee} to this bill, past and future (creates a rule)</label>` : ''}<button type="submit" hidden></button></form>`,
    html`${id ? html`<button class="btn danger" data-onclick="App.deleteThing('bills','${id}','bill')">Delete</button>` : ''}<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="billSave" data-onclick="App.submit('billForm')">${id ? 'Save' : 'Create bill'}</button>`);
}
// The currency beside the amount labels once there is more than one to pick from, and what a change of currency does
const amtCode = (code: string) => isForeign(code) || (S.lists && S.lists.currencies.filter(c => c.enabled).length > 1) ? ' · ' + code : '';
const curNote = (code: string, was: string) => [
  code === was ? isForeign(code) ? 'Amounts are in ' + code + ', shown beside the ' + S.currency + ' value at today’s rate.' : 'Amounts are in ' + code + '.' : 'Changing to ' + code + ': enter the amounts in ' + code + ', for example ' + moneyIn(100000, code) + '.',
  S.form && S.form.id ? 'Payments already linked to this bill stay linked.' : 'Enable more currencies in Settings.'];
function billCur() {
  const code = el<HTMLSelectElement>('bl-cur').value, f = S.form || {};
  el('bl-minc').textContent = amtCode(code); el('bl-maxc').textContent = amtCode(code);
  el('bl-curnote').replaceChildren(...curNote(code, f.cur0 || code).flatMap(x => { const sp = document.createElement('span'); sp.textContent = x; return [sp, document.createTextNode(' ')]; }));
}
async function saveBill() {
  const id = S.form.id, v = (x: string) => el<Field>(x).value.trim();
  const r = billPayload({ name: v('bl-name'), min: v('bl-min'), max: v('bl-max'), date: v('bl-date'), freq: v('bl-freq'), skip: v('bl-skip'), end: v('bl-end'), ext: v('bl-ext'), group: v('bl-group'),
    notes: el<HTMLTextAreaElement>('bl-notes').value, active: el<HTMLInputElement>('bl-active').checked, currency: el('bl-cur') ? v('bl-cur') : S.form.cur0 || S.currency }, !!id,
    { end: String(((S.billCache || {})[id] || {}).end_date || '').slice(0, 10), ext: String(((S.billCache || {})[id] || {}).extension_date || '').slice(0, 10) });
  if (!r.body) return formError(r.error!);
  const body = r.body;
  await busy(el('billSave'), async () => {
    await api(id ? '/bills/' + id : '/bills', { method: id ? 'PUT' : 'POST', body });
    const linked = !id && S.form.payee && el<HTMLInputElement>('bl-rule') && el<HTMLInputElement>('bl-rule').checked;
    if (linked) await billRule(body.name, S.form.payee);
    invalidate(); closeDrawer(); toast(id ? 'Bill saved' : linked ? 'Bill created · past charges linked' : 'Bill created'); route();
  });
}

/* Pay now: opens the new-transaction form filled in from the bill (name, amount, today, the bill link) and, from the bill's latest charge, the
   account, category and budget it was paid with. Nothing is saved until the form is confirmed. */
async function billPay(id: string) {
  const at = S.billCache && S.billCache[id]; if (!at) return;
  await lists();
  let last: ApiData | null = null;
  try { const gs = await api('/bills/' + id + '/transactions?limit=1'); const t = gs.data && gs.data[0] && (gs.data[0].attributes.transactions || [])[0]; if (t && t.type === 'withdrawal') last = t; } catch { /* the form still opens without them */ }
  const fixed = num(at.amount_min) === num(at.amount_max), L = S.lists!;
  // as Firefly has it, in the bill's own currency: this goes into a transaction, so it is never the converted figure
  const B = String(at.currency_code || ''), lastIn = last ? (String(last.currency_code || '') === B || !B ? num(last.amount) : String(last.foreign_currency_code || '') === B && num(last.foreign_amount) > 0 ? num(last.foreign_amount) : null) : null;
  const amount = fixed || lastIn == null ? (at.amount_avg != null ? num(at.amount_avg) : (num(at.amount_min) + num(at.amount_max)) / 2) : lastIn;
  const own = last && L.own.some(a => String(a.id) === String(last!.source_id)) ? String(last.source_id) : '';
  await newTx({ type: 'withdrawal', description: at.name, amount: String(Math.round(amount * 100) / 100), counter: last && last.destination_name || at.name, bill: id,
    category: last && last.category_name || '', budget: last && last.budget_id ? String(last.budget_id) : '', ...(own ? { account: own } : {}), ...(B ? { fa: String(Math.round(amount * 100) / 100), fc: B } : {}) });
  // Paid from an account in another currency: the bill's amount is the foreign amount and the account's own amount is an estimate at today's rate
  const f = S.form, sc = f && L.byId[f.src] && L.byId[f.src].currency;
  if (f && B && sc && String(sc) !== B) { const pr = convertToPrimary(amount, B), est = pr == null ? null : convertFromPrimary(pr, String(sc)); f.splits[0].amount = est == null ? '' : String(Math.round(est * 100) / 100); renderTxForm(); }
}

/* Pay all: every unpaid part of a split bill as one transaction with a split for each part (each linked to its own bill), in the form to confirm.
   Parts paid from different accounts are paid one by one from the expanded rows instead. */
async function billPayAll(ids: string) {
  const list = ids.split(',').filter(i => S.billCache && S.billCache[i]);
  if (list.length < 2) { if (list[0]) await billPay(list[0]); return; }
  await billPay(list[0]);
  const f = S.form, cache = S.billCache!;
  if (!f || f.splits.length !== 1) return;
  list.slice(1).forEach(id => {
    const at = cache[id], amount = at.amount_avg != null ? num(at.amount_avg) : (num(at.amount_min) + num(at.amount_max)) / 2;
    f.splits.push({ ...blankSplit(), description: at.name, amount: String(Math.round(amount * 100) / 100), counter: f.splits[0].counter, bill: id, category: f.splits[0].category, budget: f.splits[0].budget });
  });
  const base = billPart(cache[list[0]].name);
  f.title = base ? base.base : cache[list[0]].name;
  renderTxForm();
}
// Opens or closes the parts of a split bill in place: the rows are already on the page, so nothing is redrawn
function billParts(key: string, from?: HTMLElement) {
  const rows = [...document.querySelectorAll<HTMLElement>('tr.bill-part')].filter(r => r.dataset.parts === key);
  const open = !!rows.length && rows[0].hidden;
  rows.forEach(r => { r.hidden = !open; });
  const tr = from && from.closest('tr');
  const btn = tr && tr.querySelector<HTMLElement>('.bill-parts-toggle');
  if (btn) btn.setAttribute('aria-expanded', String(open));
}

// Pay now on a credit card (Overview): a transfer into the card for what is owed; nothing is saved until the form is confirmed
async function cardPay(id: string) {
  await lists();
  const a = S.lists!.accounts.find(x => String(x.id) === String(id)); if (!a) return;
  // A card in another currency: the form gets what the card is owed in its own currency (exact) and, when it's paid from
  // a main-currency account, today's equivalent as the amount leaving that account, to check against the bank's figure
  const owed = Math.max(0, -(a.nat || a).balance);
  await newTx({ type: 'transfer', description: 'Payment to ' + a.name, amount: a.unconv ? '' : String(Math.round(Math.max(0, -a.balance) * 100) / 100), dest: String(a.id), ...(a.nat ? { fa: String(owed), fc: a.currency } : {}) });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  billForm,
  billCur,
  billPay,
  billPayAll,
  billParts,
  cardPay,
  saveBill,
  subAdd,
  subIgnore,
  billRaise,
  billsView,
  billsAll,
  billsRest,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
