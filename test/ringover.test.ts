import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { overLap, pctLabel, ring } from '../app/src/features/charts';

describe('budget ring past 100%', () => {
  it('prints the real percentage, capped at 300%+', () => {
    expect(pctLabel(72)).toBe('72%');
    expect(pctLabel(100)).toBe('100%');
    expect(pctLabel(131.4)).toBe('131%');
    expect(pctLabel(300)).toBe('300%');
    expect(pctLabel(300.5)).toBe('300%+');
    expect(pctLabel(54000)).toBe('300%+');
  });
  it('handles zero, no budget and negative values', () => {
    expect(pctLabel(0)).toBe('0%');
    expect(pctLabel(-20)).toBe('0%');
    expect(pctLabel(NaN)).toBe('0%');
    expect(pctLabel(Infinity)).toBe('0%');
    expect(overLap(-5)).toBe(0);
    expect(overLap(NaN)).toBe(0);
    expect(overLap(80)).toBe(0);
    expect(overLap(100)).toBe(0);
  });
  it('draws the excess as a second lap, one extra lap at most', () => {
    expect(overLap(131)).toBeCloseTo(31);
    expect(overLap(250)).toBe(100);
    expect(overLap(900)).toBe(100);
  });
  it('keeps the ring full and adds the lap only when over', () => {
    const over = String(ring(143, 'over'));
    expect(over).toContain('>143%<');
    expect(over).toContain('stroke-dasharray="100.00 0.00"');
    expect(over).toContain('class="lap"');
    expect(over).toContain('stroke-dasharray="43.00 57.00"');
    const ok = String(ring(72, 'good'));
    expect(ok).toContain('>72%<');
    expect(ok).not.toContain('class="lap"');
    expect(String(ring(5000, 'over'))).toContain('>300%+<');
    expect(String(ring(0, '', '', '–'))).toContain('>–<');
  });
  it('has centred-label, lap and long-label styles, and the pages name the overshoot for screen readers', () => {
    const css = readFileSync('app/assets/money.css', 'utf8');
    expect(css).toMatch(/\.ring \.lap \{[^}]*stroke-width: 4/);
    expect(css).toContain('.ring .mid strong.l5');
    expect(readFileSync('app/src/pages/overview.ts', 'utf8')).toContain('of the budget used');
    expect(readFileSync('app/src/pages/budgets.ts', 'utf8')).toContain('of the budget used');
  });
});
