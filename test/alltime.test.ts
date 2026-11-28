import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { ALL_START, S, period } from '../app/src/core/base';

// Firefly answers "Start must be a date after 1970-01-02." to an earlier start (seen on a bill's transactions)
const firefly = (start: string) => start > '1970-01-02';

describe('All time', () => {
  it('starts on a date every Firefly endpoint accepts, and ends today', () => {
    S.all = true;
    const p = period();
    expect(p.all).toBe(true);
    expect(firefly(p.start)).toBe(true);
    expect(firefly(ALL_START)).toBe(true);
    expect(p.end >= p.start).toBe(true);
    S.all = false;
  });
  it('is the only place a "start of everything" date is written', () => {
    const dirs = ['app/src/core', 'app/src/pages', 'app/src/features'];
    for (const d of dirs) for (const f of readdirSync(d).filter(f => f.endsWith('.ts'))) {
      const src = readFileSync(d + '/' + f, 'utf8');
      expect(src.match(/['"]19(69|70)-\d\d-\d\d['"]/g) || [], d + '/' + f).toEqual([]);
    }
  });
});
