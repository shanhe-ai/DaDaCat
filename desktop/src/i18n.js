'use strict';
// The filenames, renderer protocol and stored IDs do not depend on UI language.
const translations = Object.freeze({
  'zh-CN': require('./locales/zh-CN.json'),
  en: require('./locales/en.json'),
  ja: require('./locales/ja.json')
});
const languages = Object.freeze({ 'zh-CN': '简体中文', en: 'English', ja: '日本語' });
const validChoice = value => typeof value === 'string' && (value === 'auto' || Object.hasOwn(languages, value));

function resolveLanguage(choice, preferences = []) {
  if (validChoice(choice) && choice !== 'auto') return choice;
  for (const preference of preferences) {
    if (typeof preference !== 'string') continue;
    const base = preference.trim().toLowerCase().split(/[-_.@]/)[0];
    if (base === 'zh') return 'zh-CN';
    if (base === 'ja' || base === 'en') return base;
  }
  return 'en';
}

function systemLanguages(app) {
  // Electron exposes the OS preference list after app readiness.
  return [...(app.getPreferredSystemLanguages?.() || []), app.getLocale?.()];
}

function catLabel(language, cat) {
  const names = translations[language].cats;
  if (!Object.hasOwn(names, cat.id)) return cat.name || cat.id;
  // Keep user-chosen names even when someone has renamed a built-in cat.
  if (cat.name && !Object.values(translations).some(t => t.cats[cat.id] === cat.name)) return cat.name;
  return names[cat.id];
}

module.exports = { translations, languages, validChoice, resolveLanguage, systemLanguages, catLabel };
