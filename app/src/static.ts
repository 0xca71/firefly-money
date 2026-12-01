import { langPref, migrateLanguage } from './core/language';
import { startSpanish } from './core/spanish';

// Privacy and 404 pages use the same catalog without starting the dashboard.
migrateLanguage();
const lang = langPref(), entry = document.currentScript;
if (lang !== 'en' && entry instanceof HTMLScriptElement) {
  const script = document.createElement('script');
  script.src = new URL(`${lang}.js`, entry.src).href;
  script.onload = startSpanish;
  document.head.append(script);
}
