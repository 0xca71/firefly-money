export const LANGS = [['en', 'English'], ['es', 'Español'], ['de', 'Deutsch'], ['zh-CN', '简体中文']] as const;
type Language = typeof LANGS[number][0];
const LANG_KEY = 'money.lang';
const LEGACY_KEY = 'money.uiLang';

function savedLanguage(): Language | undefined {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    const code: unknown = raw === null ? null : JSON.parse(raw);
    return LANGS.find(([lang]) => lang === code)?.[0];
  } catch { return undefined; }
}

export function langPref(): Language {
  const saved = savedLanguage();
  if (saved) return saved;
  const tag = typeof navigator === 'undefined' ? '' : navigator.language;
  return /^zh(?:-|$)/i.test(tag) && !/^zh-(?:Hant|TW|HK|MO)(?:-|$)/i.test(tag) ? 'zh-CN' : 'en';
}

// Old fork settings were plain values, including an explicit English override on Chinese browsers.
export function migrateLanguage() {
  try {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy !== 'en' && legacy !== 'zh-CN') return;
    if (!savedLanguage()) localStorage.setItem(LANG_KEY, JSON.stringify(legacy));
    localStorage.removeItem(LEGACY_KEY);
  } catch { /* storage may be blocked */ }
}
