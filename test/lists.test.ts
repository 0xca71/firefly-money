import { describe, expect, it } from 'vitest';
import { amountOwed, isCard, isLiab, normAccount, parsePlan, planText, stripPlan, withPlan } from '../app/src/core/lists';

describe('loan payment plan in account notes', () => {
  it('reads the plan line', () => {
    expect(parsePlan('Car loan\nMonthly payment: $1,250.50 on day 15 from Checking')).toEqual({ amount: 1250.5, day: 15, from: 'Checking' });
    expect(parsePlan('monthly payment: 300')).toEqual({ amount: 300, day: null, from: '' });
    expect(parsePlan('no plan here')).toBeNull();
    expect(parsePlan(null)).toBeNull();
  });
  it('writes it back without touching the other notes', () => {
    const notes = withPlan('Car loan', { amount: 300, day: 1, from: 'Checking' });
    expect(notes).toBe('Car loan\n\nMonthly payment: $300.00 on day 1 from Checking');
    expect(parsePlan(notes)).toEqual({ amount: 300, day: 1, from: 'Checking' });
    expect(stripPlan(notes)).toBe('Car loan');
    expect(withPlan(notes, null)).toBe('Car loan');
  });
  it('describes it', () => {
    expect(planText({ amount: 300, day: 22, from: 'Checking' })).toBe('$300.00/month on the 22nd from Checking');
    expect(planText({ amount: 0 })).toBe('');
  });
});

describe('accounts', () => {
  it('normalizes the API shape', () => {
    const a = normAccount({ id: 7, attributes: { name: 'Visa', type: 'asset', account_role: 'ccAsset', current_balance: '-120.5', notes: 'Monthly payment: 50' } });
    expect(a).toMatchObject({ id: '7', name: 'Visa', balance: -120.5, debt: 120.5, active: true, plan: { amount: 50 } });
    expect(isCard(a)).toBe(true);
  });
  it('knows which types are liabilities', () => {
    expect(['loan', 'debt', 'mortgage', 'liabilities'].every(type => isLiab({ type }))).toBe(true);
    expect(isLiab({ type: 'asset' })).toBe(false);
  });
});

describe('amount owed on a loan', () => {
  const loan = (extra: Record<string, unknown>) => normAccount({ id: 1, attributes: { name: 'Qardan', type: 'loan', current_balance: '-942230.00', currency_code: 'USD', ...extra } });
  it('prefers debt_amount over a different current_balance', () => {
    expect(loan({ debt_amount: '900000.00' })).toMatchObject({ debt: 900000, balance: -942230 });
  });
  it('falls back to current_debt, then current_balance', () => {
    expect(loan({ current_debt: '850000' }).debt).toBe(850000);
    expect(loan({ debt_amount: '900000', current_debt: '850000' }).debt).toBe(900000);
    expect(loan({}).debt).toBe(942230);
    expect(loan({ debt_amount: null, current_debt: '' }).debt).toBe(942230);
  });
  it('is positive whatever the sign or direction', () => {
    expect(loan({ debt_amount: '-900000', liability_direction: 'credit' }).debt).toBe(900000);
    expect(loan({ debt_amount: '900000', liability_direction: 'debit' }).debt).toBe(900000);
    expect(loan({ debt_amount: '0', current_balance: '-5' }).debt).toBe(0);
  });
  it('helper picks in order', () => {
    expect(amountOwed({ debt_amount: '1', current_debt: '2', current_balance: '3' })).toBe('1');
    expect(amountOwed({ current_balance: '3' })).toBe('3');
  });
});
