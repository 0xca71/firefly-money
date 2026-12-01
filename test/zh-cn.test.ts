import { afterEach, describe, expect, it, vi } from 'vitest';
import { langPref, migrateLanguage } from '../app/src/core/language';
import es from '../app/src/locales/es.json';
import { locale } from '../app/src/core/base';
import { opt } from '../app/src/core/dom';
import { startSpanish, stopSpanish } from '../app/src/core/spanish';
import zh from '../app/src/locales/zh-CN.json';

const legacy = 'money.uiLang', current = 'money.lang', region = 'money.locale';
afterEach(() => {
  for (const key of [legacy, current, region]) localStorage.removeItem(key);
  vi.restoreAllMocks();
});

describe('Simplified Chinese interface', () => {
  it.each(['en', 'zh-CN'])('migrates an explicit %s choice before the first render', code => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-Hans');
    localStorage.setItem(legacy, code);
    migrateLanguage();
    expect(langPref()).toBe(code);
    expect(localStorage.getItem(current)).toBe(JSON.stringify(code));
    expect(localStorage.getItem(legacy)).toBeNull();
  });

  it('keeps a valid current choice and never reuses the legacy one', () => {
    localStorage.setItem(legacy, 'zh-CN');
    localStorage.setItem(current, '"es"');
    migrateLanguage();
    expect(langPref()).toBe('es');
    localStorage.removeItem(current);
    expect(langPref()).toBe('en');
  });

  it.each([['zh-Hans', 'zh-CN'], ['zh-SG', 'zh-CN'], ['zh-TW', 'en'], ['zh-Hant', 'en']])('defaults %s to %s', (tag, code) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(tag);
    expect(langPref()).toBe(code);
  });
  it('does not change the number and date locale on switching to Chinese', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB');
    localStorage.setItem(current, '"zh-CN"');
    expect(locale()).toBe('en-GB');
    localStorage.setItem(region, '"de-DE"');
    expect(locale()).toBe('de-DE');
  });

  it('translates controls but leaves same-named accounts and attributes unchanged', async () => {
    document.body.innerHTML = `<label>Income</label><select>${opt(42, 'Income', 42, 'user-content')}${opt('', 'Choose…', 42)}</select><p>Budget for Income</p><span data-user-content title="Income">Income</span>`;
    localStorage.setItem(current, '"zh-CN"');
    try {
      startSpanish();
      expect(document.documentElement.lang).toBe('zh-CN');
      expect(document.querySelector('label')?.textContent).toBe('收入');
      expect(document.querySelector('option:checked')?.textContent).toBe('Income');
      expect(document.querySelector('select')?.value).toBe('42');
      expect(document.querySelector('option:last-child')?.textContent).toBe(zh['Choose…']);
      expect(document.querySelector('p')?.textContent).toContain('Income');
      const userText = document.querySelector<HTMLElement>('span[data-user-content]')!;
      userText.title = 'Budget';
      await Promise.resolve();
      expect(userText.title).toBe('Budget');
      expect(userText.textContent).toBe('Income');
    } finally { stopSpanish(); document.body.innerHTML = ''; }
  });

  it('covers all upstream keys and preserves each interpolation slot', () => {
    const catalog: Record<string, string> = zh;
    const slots = (s: string) => (s.match(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g) || []).sort().join();
    expect(Object.keys(es).filter(key => !catalog[key]?.trim())).toEqual([]);
    expect(Object.entries(catalog).filter(([key, value]) => slots(key) !== slots(value))).toEqual([]);
  });
});
