/* ================= Piggy banks over several accounts =================
   A piggy bank holds an amount on each account it is linked to. Firefly refuses an amount that is more than the
   account has free: its balance minus what every piggy bank already holds on it. These are the pure helpers
   (no page, no network) for the forms in pages/piggy.ts. Amounts are as Firefly keeps them (the piggy bank's currency). */

export type Link = { id: string, amount: number };                              // one account a piggy bank holds money on
export type Holder = { id: string, accounts: Link[] };                          // a piggy bank, for the free-balance sum
export type Acct = { id: string, name: string, balance: number, currency: string, unknown?: boolean };
export type Row = { account_id: string, current_amount: string };               // as Firefly's PUT/POST wants it

export const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// What the piggy banks hold on one account, leaving one of them out (the one being edited)
export function heldOn(accountId: string, piggies: Holder[], except = ''): number {
  let sum = 0;
  for (const p of piggies) if (p.id !== except) for (const a of p.accounts) if (a.id === accountId) sum += a.amount;
  return cents(sum);
}
// What an account can still give to piggy banks: its balance minus everything they hold. Can be negative.
export const freeOn = (balance: number, held: number) => cents(balance - held);

// Accounts a piggy bank can sit on: its currency only (a piggy bank has one), and any already linked stay listed
export function linkable(accts: Acct[], cur: string, linked: string[] = []): Acct[] {
  return accts.filter(a => linked.includes(a.id) || (a.currency || cur).toUpperCase() === cur.toUpperCase());
}
export const wrongCurrency = (accts: Acct[], cur: string): Acct[] => accts.filter(a => a.currency && a.currency.toUpperCase() !== cur.toUpperCase());

// The accounts[] Firefly's update wants: every linked account with what it holds
export const rows = (links: Link[]): Row[] => links.map(l => ({ account_id: l.id, current_amount: String(cents(l.amount)) }));

// Edit form: the accounts ticked (with the amount typed for each) against what the piggy bank held before.
// Returns the first problem in plain words, or the links to send.
export type FormCheck = { error: string, links: Link[] };
export function checkLinks(picked: Link[], before: Link[], accts: Acct[], piggies: Holder[], pid: string, fmt: (n: number) => string): FormCheck {
  const nameOf = (id: string) => (accts.find(a => a.id === id) || { name: 'That account' }).name;
  if (!picked.length) return { error: 'Pick at least one account for the money to sit in.', links: [] };
  const unlinked = unlinkProblems(picked, before);
  if (unlinked.length) return { error: unlinkMessage(unlinked.map(l => nameOf(l.id)), unlinked.map(l => l.amount), fmt), links: [] };
  for (const l of picked) {
    if (!(l.amount >= 0)) return { error: 'The amount on ' + nameOf(l.id) + ' can’t be negative.', links: [] };
    const a = accts.find(x => x.id === l.id);
    if (!a) continue;
    const room = freeOn(a.balance, heldOn(l.id, piggies, pid));      // what this piggy bank may hold there
    if (l.amount > room + 0.004) return { error: lackMessage(a.name, Math.max(0, room), fmt), links: [] };
  }
  return { error: '', links: picked.map(l => ({ id: l.id, amount: cents(l.amount) })) };
}
// Accounts taken off the piggy bank that still hold money in it
export const unlinkProblems = (picked: Link[], before: Link[]): Link[] =>
  before.filter(b => b.amount > 0.004 && !picked.some(p => p.id === b.id));
export function unlinkMessage(names: string[], amounts: number[], fmt: (n: number) => string): string {
  const list = names.map((n, i) => n + ' (' + fmt(amounts[i]) + ')').join(', ');
  return list + ' still ' + (names.length === 1 ? 'holds' : 'hold') + ' money from this piggy bank. Set the amount to 0 and put it on another account first, or take it out, then unlink.';
}
export const lackMessage = (name: string, free: number, fmt: (n: number) => string) => name + ' only has ' + fmt(free) + ' free.';

// Add or take out money. parts: how much on each account (one entry for a single account).
// Returns the whole accounts[] to send, every linked account with its new amount, or the problem in plain words.
export type MoveCheck = { error: string, links: Link[] };
export function checkMove(linked: Link[], parts: Link[], dir: number, total: number, accts: Acct[], piggies: Holder[], pid: string, fmt: (n: number) => string): MoveCheck {
  const nameOf = (id: string) => (accts.find(a => a.id === id) || { name: 'That account' }).name;
  const used = parts.filter(p => p.amount > 0);
  if (!(total > 0)) return { error: 'Enter an amount above zero.', links: [] };
  const diff = cents(total - used.reduce((s, p) => s + p.amount, 0));
  if (Math.abs(diff) > 0.004) return { error: splitMessage(diff, fmt), links: [] };
  for (const p of used) {
    const cur = (linked.find(l => l.id === p.id) || { amount: 0 }).amount, a = accts.find(x => x.id === p.id);
    if (dir < 0) { if (p.amount > cur + 0.004) return { error: nameOf(p.id) + ' only holds ' + fmt(cur) + ' of this piggy bank.', links: [] }; continue; }
    if (a) {
      const free = freeOn(a.balance, heldOn(p.id, piggies));        // everything held, this piggy bank's own included
      if (p.amount > free + 0.004) return { error: lackMessage(a.name, Math.max(0, free), fmt) + (linked.length < 2 ? ' Link another account in Edit to add more.' : ''), links: [] };
    }
  }
  return { error: '', links: linked.map(l => ({ id: l.id, amount: cents(Math.max(0, l.amount + dir * (used.find(p => p.id === l.id) || { amount: 0 }).amount)) })) };
}
export const splitMessage = (diff: number, fmt: (n: number) => string) =>
  diff > 0 ? 'The parts are ' + fmt(diff) + ' short of the amount.' : 'The parts are ' + fmt(-diff) + ' over the amount.';

// Firefly's field errors (already run through tidyErrors) as plain words. "Accounts 0 current amount This amount cannot
// be added to the piggy bank." names the account by its position in what was sent.
export function piggyError(msg: string, sent: { name: string, free?: number }[], fmt: (n: number) => string): string {
  return String(msg).split('\n').map(line => {
    const m = line.match(/^Accounts[ .](\d+)[ .](?:current[ _]amount|amount) ?(.*)$/i);
    if (!m) return line;
    const a = sent[+m[1]], name = a ? a.name : 'One of the accounts';
    if (/cannot be added|more than|too (?:large|big)|exceed/i.test(m[2])) return a && a.free != null ? lackMessage(name, Math.max(0, a.free), fmt) : name + ' doesn’t have that much free.';
    if (/cannot be (?:removed|taken)|less than/i.test(m[2])) return name + ' doesn’t hold that much of this piggy bank.';
    if (/numeric|valid|number/i.test(m[2])) return 'Enter a valid amount for ' + name + '.';
    return name + ': ' + m[2].replace(/\.$/, '') + '.';
  }).join('\n');
}
