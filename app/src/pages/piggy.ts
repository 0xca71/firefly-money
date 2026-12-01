import { html, htmlList } from '../core/html';
import { AuthError, api, getAll } from '../core/api';
import { busy } from '../core/auth';
import { App, S, el, fmtDate, money0, moneyIn, num, todayIso, type ApiData, type Field } from '../core/base';
import { inPrimary, isForeign } from '../core/fx';
import { closeDrawer, formError, head, openDrawer, opt, toast, emptyState } from '../core/dom';
import { isAsset, isCard, lists } from '../core/lists';
import { VIEWS, route } from '../core/router';
import { goalPace } from '../features/pace';
import { SERIES, ring } from '../features/charts';
import { customizeButton, pageCard, pageOpt } from '../features/pageopts';
import { emptyNote, panelHead } from '../core/ui';
import { type Acct, type Link, cents, checkLinks, checkMove, freeOn, heldOn, linkable, piggyError, rows, unlinkMessage, wrongCurrency } from '../features/piggyaccts';

/* ================= Piggy banks ================= */
// What a goal needs from here on, and a chip saying whether it keeps up (shared with the Overview's Savings goals card)
export function paceBits(p: Piggy) {
  const g = goalPace(p, todayIso());
  if (g.status === 'done') return { line: 'Goal reached', chip: html`<span class="chip good">Reached</span>` };
  if (g.status === 'open') return { line: money0(g.left) + ' to go', chip: '' };
  if (g.status === 'late') return { line: money0(g.left) + ' still to go, target date passed', chip: html`<span class="chip bad">Past due</span>` };
  return { line: 'Save ' + money0(g.perMonth) + '/month to reach it by ' + fmtDate(p.targetDate),
    chip: g.status === 'behind' ? html`<span class="chip warn" title="Where an even pace from the start date would be by now">${money0(g.gap)} behind</span>` : html`<span class="chip good">On track</span>` };
}
export type PiggyAccount = { id: string, name: string, amount: number };
export type Piggy = ReturnType<typeof normPiggy>;
export function normPiggy(p: ApiData) {
  const at = p.attributes || {};
  const accounts: PiggyAccount[] = (at.accounts || []).map((x: ApiData) => ({ id: String(x.account_id ?? x.id), name: x.name || x.account_name || '', amount: num(x.current_amount) }));
  if (!accounts.length && at.account_id) accounts.push({ id: String(at.account_id), name: at.account_name || '', amount: num(at.current_amount) });
  // A piggy bank in another currency: the figures the pages show and add up are in the main currency (core/fx.ts),
  // and nat has them as Firefly keeps them, for its forms (accounts[].amount is always as Firefly keeps it).
  const cur = isForeign(at.currency_code) ? String(at.currency_code).toUpperCase() : '', c = (v: unknown) => cur ? inPrimary(v, cur) : num(v);
  return { id: String(p.id), name: at.name, target: c(at.target_amount), current: c(at.current_amount), left: c(at.left_to_save), perMonth: c(at.save_per_month),
    cur, nat: { target: num(at.target_amount), current: num(at.current_amount) },
    targetDate: at.target_date || '', startDate: at.start_date || '', notes: at.notes || '', active: at.active !== false, accounts, group: at.object_group_title || '' };
}
VIEWS.piggy = async (r, paint) => {
  const L = await lists();
  const piggies = (await getAll('/piggy-banks')).map(normPiggy);
  S.piggyCache = Object.fromEntries(piggies.map(p => [p.id, p]));
  const saved = piggies.reduce((s, p) => s + p.current, 0), goal = piggies.reduce((s, p) => s + p.target, 0);
  // Customize: the order (groups get their headings only when sorted by group), reached goals, rings or bars
  const sort = pageOpt('piggy', 'sort'), pctOf = (p: Piggy) => p.target ? Math.min(100, p.current / p.target * 100) : 0;
  const shown = piggies.filter(p => pageCard('piggy', 'done') || !(p.target && p.current >= p.target));
  shown.sort(sort === 'progress' ? (a, b) => pctOf(b) - pctOf(a) : sort === 'date' ? (a, b) => (a.targetDate || '9999').localeCompare(b.targetDate || '9999')
    : sort === 'left' ? (a, b) => (b.target - b.current) - (a.target - a.current) : (a, b) => a.group.localeCompare(b.group));
  const bars = pageOpt('piggy', 'style') === 'bar';
  const cards = htmlList(shown.map((p, i) => {
    const heading = sort === 'group' && p.group && (i === 0 || shown[i - 1].group !== p.group) ? html`<div class="eyebrow full" style="margin:8px 0 -6px">${p.group}</div>` : '';
    const pct = pctOf(p);
    return html`${heading}<section class="panel"><div class="panel-head"><h2>${p.name}</h2><button class="btn small" data-onclick="App.piggyForm('${p.id}')">Edit</button></div><p class="lead">${accountLine(p, L)}${p.targetDate ? ' · by ' + fmtDate(p.targetDate) : ''}</p>${bars ? html`<div class="goal goal-bar"><div class="goal-nums"><span class="total num">${money0(p.current)}</span><span class="neutral">of ${money0(p.target)}</span><span class="num goal-pct">${pct.toFixed(0)}%</span></div><div class="track"><div class="fill good" style="width:${pct.toFixed(1)}%"></div></div><div class="sub-s">${paceBits(p).line} ${paceBits(p).chip}</div></div>`
      : html`<div class="goal">${ring(pct, 'good', 'saved')}<div><div class="total num" style="margin-bottom:2px">${money0(p.current)}</div><div class="neutral">of ${money0(p.target)}</div><div class="sub-s" style="margin-top:8px">${paceBits(p).line} ${paceBits(p).chip}</div></div></div>`}<div style="display:flex;gap:8px"><button class="btn small" data-onclick="App.piggyMoney('${p.id}',1)">+ Add money</button><button class="btn small" data-onclick="App.piggyMoney('${p.id}',-1)">− Take out</button></div></section>`;
  }));
  paint(html`${head('Piggy banks', piggies.length ? money0(saved) + ' saved toward ' + money0(goal) + ' in goals' : 'Set money aside for goals', html`${customizeButton('piggy')}<button class="btn primary" data-onclick="App.piggyForm()">+ New piggy bank</button>`)}${cards ?
    html`<div class="flow" data-min="320">${pageCard('piggy', 'chart') ? html`<section class="panel full">${panelHead('All goals at a glance', html`${money0(saved)} of ${money0(goal)} saved · ${goal ? Math.round(saved / goal * 100) : 0}% of the way`)}<div class="parts goal-parts">${htmlList(shown.map((p, i) => html`<div class="part"><i style="background:${SERIES[i % SERIES.length]}"></i><span class="name">${p.name}<span class="sub-s">${money0(p.current)} of ${money0(p.target)}</span></span><span class="track"><span class="fill" style="width:${pctOf(p).toFixed(1)}%;background:${SERIES[i % SERIES.length]}"></span></span><span class="num">${pctOf(p).toFixed(0)}%</span></div>`))}</div></section>` : ''}${cards}</div>` :
    piggies.length ? html`<section class="panel"><div class="center-empty">Every goal is reached. Turn on Goals already reached under Customize to see them.</div></section>` : html`<section class="panel">${emptyState('goals', 'No piggy banks yet', 'Set money aside for a goal, like a trip, tuition or an emergency fund, and track how close you are.', html`<button class="btn primary" data-onclick="App.piggyForm()">+ New piggy bank</button>`)}</section>`}`);
};
// Where each linked account stands, on a card: one name, or every name with what the piggy bank holds there
function accountLine(p: Piggy, L: NonNullable<typeof S.lists>) {
  const nm = (a: PiggyAccount) => a.name || (L.byId[a.id] || {}).name || '';
  if (p.accounts.length > 1) return p.accounts.filter(a => nm(a)).map(a => nm(a) + ' ' + moneyIn(a.amount, p.cur)).join(', ');
  return p.accounts.map(nm).filter(Boolean).join(', ') || 'No account';
}
// The asset accounts a piggy bank can sit on, with their balances as Firefly keeps them (the piggy bank's currency only)
const pgCur = (p: Piggy | null) => p && p.cur ? p.cur : S.currency;
const ownAssets = (): Acct[] => S.lists!.own.filter(a => isAsset(a) && !isCard(a)).map(a => ({ id: a.id, name: a.name, balance: a.nat ? a.nat.balance : a.balance, currency: a.currency || S.currency }));
function pgAccounts(p: Piggy | null): Acct[] {
  const cur = pgCur(p), linked = p ? p.accounts.map(a => a.id) : [], own = ownAssets();
  const lost: Acct[] = (p ? p.accounts : []).filter(a => !own.some(o => o.id === a.id)).map(a => ({ id: a.id, name: a.name || 'Account ' + a.id, balance: 0, currency: cur, unknown: true }));
  return [...linkable(own, cur, linked), ...lost];
}
const holders = () => Object.values<Piggy>(S.piggyCache || {}).map(x => ({ id: x.id, accounts: x.accounts as Link[] }));
const fmtFor = (p: Piggy | null) => { const cur = p ? p.cur : ''; return (n: number) => moneyIn(n, cur); };
const amtIn = (id: string) => { const f = el<HTMLInputElement>(id); return f ? num(f.value) : 0; };
const ticked = (id: string) => { const b = el<HTMLInputElement>('pa-on-' + id); return !!b && b.checked; };

function piggyForm(id?: string) {
  const L = S.lists!, p: Piggy | null = id ? S.piggyCache![id] : null, fmt = fmtFor(p);
  S.form = { id };
  const list = pgAccounts(p), linked = p ? p.accounts : [];
  const def = (L.own.find(a => a.role === 'savingAsset') || L.own.find(a => isAsset(a) && !isCard(a)) || {}).id || '';
  const first = list.some(x => x.id === def) ? def : (list[0] || {}).id;
  const on = (a: Acct) => p ? linked.some(l => l.id === a.id) : a.id === first;
  const others = wrongCurrency(ownAssets(), pgCur(p)).length;
  const rowHtml = (a: Acct) => {
    const cur = linked.find(l => l.id === a.id), room = a.unknown ? null : Math.max(0, freeOn(a.balance, heldOn(a.id, holders(), id || '')));
    return html`<div class="pg-acct"><div class="pg-name"><label class="check"><input type="checkbox" id="pa-on-${a.id}"${on(a) ? ' checked' : ''} data-onchange="App.piggyAcct('${a.id}')"><span>${a.name}</span></label>${room == null ? '' : html`<span class="sub-s">Up to ${fmt(room)}</span>`}</div><input type="number" min="0" step="0.01" id="pa-${a.id}" aria-label="Amount on ${a.name}" placeholder="0.00" value="${cur && cur.amount ? cur.amount : ''}"${on(a) ? '' : ' disabled'} data-oninput="App.piggySum()"></div>`;
  };
  openDrawer(id ? 'Edit piggy bank' : 'New piggy bank',
    html`<form id="pgForm" data-onsubmit="event.preventDefault();App.savePiggy()"><label>Name<input type="text" id="p-name" value="${p ? p.name : ''}" required></label><div class="grid2"><label>Goal amount<input type="number" min="0.01" step="0.01" id="p-target" value="${p ? p.nat.target : ''}" required data-oninput="App.piggySum()"></label><label>Target date (optional)<input type="date" id="p-date" value="${p && p.targetDate ? String(p.targetDate).slice(0, 10) : ''}"></label></div><fieldset class="pg-accts"><legend>Accounts the money sits in</legend>${htmlList(list.map(rowHtml))}</fieldset><p class="hint" id="pg-note">${list.length > 1 ? 'Tick every account that holds some of it and type how much is on each.' : 'Type how much is already saved (optional).'}</p>${others ? html`<p class="hint">Accounts in another currency are left out: a piggy bank has one currency.</p>` : ''}<p class="hint" id="pg-sum"></p><label>Group (optional)<input type="text" id="p-group" list="dl-pgroups" value="${p ? p.group : ''}"></label><datalist id="dl-pgroups">${htmlList([...new Set(Object.values<any>(S.piggyCache || {}).map(x => x.group).filter(Boolean))].map(g => html`<option value="${g}">`))}</datalist><label>Notes<textarea id="p-notes" rows="3">${p ? p.notes : ''}</textarea></label><button type="submit" hidden></button></form>${id ? html`<div id="pgHistory"><p class="sub-s">Loading history…</p></div>` : ''}`,
    html`${id ? html`<button class="btn danger" data-onclick="App.deleteThing('piggy-banks','${id}','piggy bank')">Delete</button>` : ''}<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="pgSave" data-onclick="App.submit('pgForm')">${id ? 'Save' : 'Create piggy bank'}</button>`);
  piggySum();
  if (id) getAll('/piggy-banks/' + id + '/events').then(ev => {
    const box = el('pgHistory'); if (!box) return;
    box.innerHTML = String(html`<h3 style="font-size:14px;margin:8px 0 12px">History</h3>${ev.length ? html`<div class="list">${htmlList(ev.map(e => {
      const a = num(e.attributes.amount);
      return html`<div class="row"><span class="name">${fmtDate(e.attributes.created_at || e.attributes.date)}${e.attributes.transaction_journal_id ? html` <span class="sub-s">· from a transaction</span>` : ''}</span><span class="num ${a < 0 ? 'neg' : 'pos'}">${a > 0 ? '+' : ''}${fmt(a)}</span></div>`;
    }))}</div>` : html`${emptyNote('No changes yet.')}`}`);
  }).catch(() => { const box = el('pgHistory'); if (box) box.innerHTML = ''; });
}
// Tick or untick an account in the form. One that still holds money can't be unticked: it springs back with the reason.
function piggyAcct(aid: string) {
  const box = el<HTMLInputElement>('pa-on-' + aid), f = el<HTMLInputElement>('pa-' + aid); if (!box || !f) return;
  const p: Piggy | null = S.form.id ? S.piggyCache![S.form.id] : null;
  if (!box.checked && amtIn('pa-' + aid) > 0) {
    box.checked = true;
    const name = (pgAccounts(p).find(a => a.id === aid) || { name: 'This account' }).name;
    return formError(unlinkMessage([name], [amtIn('pa-' + aid)], fmtFor(p)));
  }
  f.disabled = !box.checked;
  if (box.checked) f.focus();
  piggySum();
}
// What the ticked accounts add up to, against the goal
function piggySum() {
  const note = el('pg-sum'); if (!note) return;
  const p: Piggy | null = S.form.id ? S.piggyCache![S.form.id] : null, fmt = fmtFor(p);
  const total = pgAccounts(p).reduce((s, a) => s + (ticked(a.id) ? amtIn('pa-' + a.id) : 0), 0), goal = amtIn('p-target');
  note.textContent = total > 0 ? 'Saved across accounts: ' + fmt(cents(total)) + (goal > 0 ? ' of ' + fmt(goal) : '') : '';
}
async function savePiggy() {
  const id = S.form.id, v = (x: string) => el<Field>(x) ? el<Field>(x).value.trim() : '';
  if (!v('p-name')) return formError('Give it a name.');
  if (!(num(v('p-target')) > 0)) return formError('Set a goal amount above zero.');
  const p: Piggy | null = id ? S.piggyCache![id] : null, accts = pgAccounts(p), fmt = fmtFor(p);
  const picked: Link[] = accts.filter(a => ticked(a.id)).map(a => ({ id: a.id, amount: amtIn('pa-' + a.id) }));
  const chk = checkLinks(picked, p ? (p.accounts as Link[]) : [], accts.filter(a => !a.unknown), holders(), id || '', fmt);
  if (chk.error) return formError(chk.error);
  const body: any = { name: v('p-name'), target_amount: String(num(v('p-target'))), notes: el<HTMLTextAreaElement>('p-notes').value, object_group_title: v('p-group'), accounts: rows(chk.links) };
  if (v('p-date')) body.target_date = v('p-date');
  if (!id) { body.start_date = todayIso(); body.transaction_currency_code = S.currency; }
  const sent = chk.links.map(l => { const a = accts.find(x => x.id === l.id)!; return { name: a.name, free: a.unknown ? undefined : freeOn(a.balance, heldOn(l.id, holders(), id || '')) }; });
  await busy(el('pgSave'), async () => {
    await sendPiggy(id ? '/piggy-banks/' + id : '/piggy-banks', id ? 'PUT' : 'POST', body, sent, fmt);
    closeDrawer(); toast(id ? 'Piggy bank saved' : 'Piggy bank created'); route();
  });
}
// Firefly's refusal about an amount, as plain words naming the account
async function sendPiggy(path: string, method: 'PUT' | 'POST', body: ApiData, sent: { name: string, free?: number }[], fmt: (n: number) => string) {
  try { return await api(path, { method, body }); }
  catch (e) { if (e instanceof Error && !(e instanceof AuthError)) e.message = piggyError(e.message, sent, fmt); throw e; }
}
function piggyMoney(id: string, dir: number) {
  const p: Piggy = S.piggyCache![id], fmt = fmtFor(p), L = S.lists!;
  S.form = { id, dir };
  const accts = pgAccounts(p), held = holders(), nm = (a: PiggyAccount) => a.name || (L.byId[a.id] || {}).name || 'Account ' + a.id;
  const free = (a: PiggyAccount) => { const x = accts.find(y => y.id === a.id); return x && !x.unknown ? Math.max(0, freeOn(x.balance, heldOn(a.id, held))) : null; };
  const info = (a: PiggyAccount) => { const f = free(a); return dir > 0 && f != null ? 'holds ' + fmt(a.amount) + ', ' + fmt(f) + ' free' : 'holds ' + fmt(a.amount); };
  const many = p.accounts.length > 1;
  openDrawer((dir > 0 ? 'Add money to ' : 'Take money out of ') + p.name,
    html`<form id="pmForm" data-onsubmit="event.preventDefault();App.savePiggyMoney()"><p class="sub-s" style="margin-top:0">Currently ${moneyIn(p.nat.current, p.cur)} of ${moneyIn(p.nat.target, p.cur)}. This only moves money in Firefly’s bookkeeping — no transaction is created.</p>${many ? html`<label>Account<select id="pm-acc" data-onchange="App.piggySplit()">${htmlList(p.accounts.map(a => opt(a.id, nm(a) + ' (' + info(a) + ')', '', 'user-content')))}<option value="__split">Split across accounts</option></select></label>` : p.accounts[0] ? html`<p class="pg-one"><span>${nm(p.accounts[0])}</span><span class="sub-s">${info(p.accounts[0])}</span></p>` : ''}<label>Amount<input type="number" min="0.01" step="0.01" id="pm-amt" data-oninput="App.piggySplit()" required></label>${many ? html`<fieldset class="pg-accts" id="pm-split" hidden><legend>How much from each account</legend>${htmlList(p.accounts.map(a => html`<div class="pg-acct"><div class="pg-name"><span>${nm(a)}</span><span class="sub-s">${info(a)}</span></div><input type="number" min="0" step="0.01" id="pm-s-${a.id}" aria-label="Amount on ${nm(a)}" placeholder="0.00" data-oninput="App.piggySplit()"></div>`))}</fieldset><p class="hint" id="pm-sum" hidden></p>` : ''}<button type="submit" hidden></button></form>`,
    html`<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="pmSave" data-onclick="App.submit('pmForm')">${dir > 0 ? 'Add' : 'Take out'}</button>`);
}
// Show the per-account fields when Split is picked, and how the parts stand against the amount
function piggySplit() {
  const sel = el<HTMLSelectElement>('pm-acc'), box = el('pm-split'), sum = el('pm-sum'); if (!sel || !box || !sum) return;
  const split = sel.value === '__split', p: Piggy = S.piggyCache![S.form.id], fmt = fmtFor(p);
  box.hidden = sum.hidden = !split;
  if (!split) return;
  const total = amtIn('pm-amt'), parts = cents(p.accounts.reduce((s, a) => s + amtIn('pm-s-' + a.id), 0)), diff = cents(total - parts);
  sum.textContent = 'Placed ' + fmt(parts) + ' of ' + fmt(total) + '.' + (Math.abs(diff) < 0.005 ? ' All set.' : diff > 0 ? ' ' + fmt(diff) + ' left to place.' : ' ' + fmt(-diff) + ' over.');
  sum.classList.toggle('ok', Math.abs(diff) < 0.005 && total > 0);
}
async function savePiggyMoney() {
  const { id, dir } = S.form, p: Piggy = S.piggyCache![id], total = amtIn('pm-amt'), fmt = fmtFor(p);
  if (!p.accounts.length) return formError('This piggy bank has no account linked. Edit it to link one.');
  const sel = el<HTMLSelectElement>('pm-acc'), split = !!sel && sel.value === '__split';
  const parts: Link[] = split ? p.accounts.map(a => ({ id: a.id, amount: amtIn('pm-s-' + a.id) })) : [{ id: sel ? sel.value : p.accounts[0].id, amount: total }];
  const accts = pgAccounts(p), chk = checkMove(p.accounts as Link[], parts, dir, total, accts.filter(a => !a.unknown), holders(), id, fmt);
  if (chk.error) return formError(chk.error);
  const sent = chk.links.map(l => { const a = accts.find(x => x.id === l.id); return { name: a ? a.name : 'Account ' + l.id, free: a && !a.unknown ? freeOn(a.balance, heldOn(l.id, holders())) : undefined }; });
  await busy(el('pmSave'), async () => {
    await sendPiggy('/piggy-banks/' + id, 'PUT', { accounts: rows(chk.links) }, sent, fmt);
    closeDrawer(); toast(dir > 0 ? 'Money added' : 'Money taken out'); route();
  });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  piggyForm,
  piggyAcct,
  piggySum,
  savePiggy,
  piggyMoney,
  piggySplit,
  savePiggyMoney,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
