import { describe, expect, it } from 'vitest';
import { appVersion } from '../app/src/features/whatsnew';

describe('appVersion', () => {
  it('reads the version from a release image stamp', () => {
    expect(appVersion('v2.0.0 (c78fd51 · 2026-10-29)')).toBe('2.0.0');
    expect(appVersion('v2.1.3 (abc1234 · 2026-12-01)')).toBe('2.1.3');
    expect(appVersion('v2.2.0-beta.1 (abc1234 · 2026-12-01)')).toBe('2.2.0');
  });
  it('falls back to the newest release with notes for main and local builds', () => {
    expect(appVersion('c78fd51 · 2026-10-29')).toBe('2.8.1');
    expect(appVersion('${MONEY_VERSION}')).toBe('2.8.1');
    expect(appVersion('')).toBe('2.8.1');
  });
});

import { readFileSync } from 'node:fs';
describe('What\'s new sheet fits the phone frame', () => {
  const css = readFileSync('app/assets/money.css', 'utf8');
  it('caps every dialog to the dynamic viewport minus the safe-area insets', () => {
    const rule = css.match(/\n {2}dialog \{[^}]*\}/)![0];
    expect(rule).toContain('max-height: calc(100dvh - 48px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))');
    expect(rule).toContain('overflow-y: auto');
  });
  it('lets the What\'s new sheet inherit that cap and scroll its list, keeping the buttons in view', () => {
    const rule = css.match(/dialog\.whatsnew \{[^}]*\}/)![0];
    expect(rule).not.toContain('max-height');
    expect(css).toMatch(/\.whatsnew \.wn-list \{[^}]*overflow-y: auto/);
  });
});
