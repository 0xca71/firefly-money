import { describe, expect, it } from 'vitest';
import { checkLinks, checkMove, freeOn, heldOn, linkable, piggyError, rows, unlinkProblems, wrongCurrency, type Acct, type Holder } from '../app/src/features/piggyaccts';
import { tidyErrors } from '../app/src/features/billform';

const fmt = (n: number) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
const accts: Acct[] = [
  { id: '1', name: 'Chase Checking', balance: 2164.95, currency: 'USD' },
  { id: '2', name: 'Savings', balance: 10000, currency: 'USD' },
  { id: '3', name: 'Rupee account', balance: 90000, currency: 'INR' },
];
// Rabab's Tuition holds $3 on Chase; the Trip holds nothing there
const piggies: Holder[] = [{ id: '10', accounts: [{ id: '1', amount: 3 }] }, { id: '11', accounts: [{ id: '2', amount: 600 }] }];

describe('free balance', () => {
  it('is the balance minus what every piggy bank holds there', () => {
    expect(freeOn(2164.95, heldOn('1', piggies))).toBe(2161.95);
    expect(freeOn(10000, heldOn('2', piggies))).toBe(9400);
  });
  it('leaves the piggy bank being edited out of what is held', () => {
    expect(heldOn('1', piggies, '10')).toBe(0);
    expect(heldOn('1', piggies, '11')).toBe(3);
  });
  it('rounds to cents and can go negative', () => {
    expect(freeOn(0.3, 0.1)).toBe(0.2);
    expect(freeOn(5, 7.5)).toBe(-2.5);
  });
});

describe('accounts a piggy bank can use', () => {
  it('lists its own currency, and keeps an account already linked', () => {
    expect(linkable(accts, 'USD').map(a => a.id)).toEqual(['1', '2']);
    expect(linkable(accts, 'USD', ['3']).map(a => a.id)).toEqual(['1', '2', '3']);
    expect(wrongCurrency(accts, 'USD').map(a => a.id)).toEqual(['3']);
  });
});

describe('edit form', () => {
  const before = [{ id: '1', amount: 3 }];
  it('sends every linked account with its amount as a string', () => {
    const r = checkLinks([{ id: '1', amount: 3 }, { id: '2', amount: 1200.5 }], before, accts, piggies, '10', fmt);
    expect(r.error).toBe('');
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '3' }, { account_id: '2', current_amount: '1200.5' }]);
  });
  it('needs one account', () => {
    expect(checkLinks([], before, accts, piggies, '10', fmt).error).toMatch(/at least one account/);
  });
  it('refuses to unlink an account that still holds money, and says so', () => {
    expect(unlinkProblems([{ id: '2', amount: 5 }], before)).toEqual(before);
    expect(checkLinks([{ id: '2', amount: 5 }], before, accts, piggies, '10', fmt).error).toBe('Chase Checking ($3.00) still holds money from this piggy bank. Set the amount to 0 and put it on another account first, or take it out, then unlink.');
  });
  it('lets an account go once it holds nothing', () => {
    expect(checkLinks([{ id: '2', amount: 3 }], [{ id: '1', amount: 0 }], accts, piggies, '10', fmt).error).toBe('');
    expect(unlinkProblems([{ id: '2', amount: 3 }], [{ id: '1', amount: 0 }])).toEqual([]);
  });
  it('holds no more on an account than it has free', () => {
    expect(checkLinks([{ id: '1', amount: 2164.96 }], before, accts, piggies, '10', fmt).error).toBe('Chase Checking only has $2,164.95 free.');
    expect(checkLinks([{ id: '1', amount: 2164.95 }], before, accts, piggies, '10', fmt).error).toBe('');
  });
});

describe('add and take out', () => {
  const linked = [{ id: '1', amount: 3 }, { id: '2', amount: 600 }];
  it('adds to one account and sends the whole list', () => {
    const r = checkMove(linked, [{ id: '2', amount: 400 }], 1, 400, accts, piggies, '10', fmt);
    expect(r.error).toBe('');
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '3' }, { account_id: '2', current_amount: '1000' }]);
  });
  it('says how much is free on the account, from the user’s case', () => {
    const r = checkMove([{ id: '1', amount: 3 }], [{ id: '1', amount: 3550 }], 1, 3550, accts, piggies, '10', fmt);
    expect(r.error).toBe('Chase Checking only has $2,161.95 free. Link another account in Edit to add more.');
  });
  it('splits across accounts when the parts match the amount', () => {
    const r = checkMove(linked, [{ id: '1', amount: 1000 }, { id: '2', amount: 2550 }], 1, 3550, accts, piggies, '10', fmt);
    expect(r.error).toBe('');
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '1003' }, { account_id: '2', current_amount: '3150' }]);
  });
  it('refuses a split that does not add up', () => {
    expect(checkMove(linked, [{ id: '1', amount: 1000 }, { id: '2', amount: 2000 }], 1, 3550, accts, piggies, '10', fmt).error).toBe('The parts are $550.00 short of the amount.');
    expect(checkMove(linked, [{ id: '1', amount: 1000 }, { id: '2', amount: 3000 }], 1, 3550, accts, piggies, '10', fmt).error).toBe('The parts are $450.00 over the amount.');
  });
  it('ignores a part left at zero and checks each part against its account', () => {
    expect(checkMove(linked, [{ id: '1', amount: 0 }, { id: '2', amount: 50 }], 1, 50, accts, piggies, '10', fmt).error).toBe('');
    expect(checkMove(linked, [{ id: '1', amount: 3000 }, { id: '2', amount: 550 }], 1, 3550, accts, piggies, '10', fmt).error).toBe('Chase Checking only has $2,161.95 free.');
  });
  it('takes out no more than an account holds, and never drops below zero', () => {
    expect(checkMove(linked, [{ id: '1', amount: 4 }], -1, 4, accts, piggies, '10', fmt).error).toBe('Chase Checking only holds $3.00 of this piggy bank.');
    const r = checkMove(linked, [{ id: '1', amount: 3 }, { id: '2', amount: 100 }], -1, 103, accts, piggies, '10', fmt);
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '0' }, { account_id: '2', current_amount: '500' }]);
  });
  it('needs an amount', () => {
    expect(checkMove(linked, [{ id: '1', amount: 0 }], 1, 0, accts, piggies, '10', fmt).error).toBe('Enter an amount above zero.');
  });
});

describe('Firefly’s refusals in plain words', () => {
  const sent = [{ name: 'Chase Checking', free: 2161.95 }, { name: 'Savings' }];
  const raw = tidyErrors({ 'accounts.0.current_amount': ['This amount cannot be added to the piggy bank.'] });
  it('starts from the run-on wording the app used to show', () => {
    expect(raw).toBe('Accounts 0 current amount This amount cannot be added to the piggy bank.');
  });
  it('names the account and what it has free', () => {
    expect(piggyError(raw, sent, fmt)).toBe('Chase Checking only has $2,161.95 free.');
  });
  it('works without a known balance, and for the second account', () => {
    expect(piggyError(tidyErrors({ 'accounts.1.current_amount': ['This amount cannot be added to the piggy bank.'] }), sent, fmt)).toBe('Savings doesn’t have that much free.');
  });
  it('maps a bad number and leaves other messages alone', () => {
    expect(piggyError('Accounts 1 current amount must be numeric.', sent, fmt)).toBe('Enter a valid amount for Savings.');
    expect(piggyError('Name is required.', sent, fmt)).toBe('Name is required.');
    expect(piggyError(raw + '\nName is required.', sent, fmt)).toBe('Chase Checking only has $2,161.95 free.\nName is required.');
  });
});
