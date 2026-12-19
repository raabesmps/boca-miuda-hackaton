import { createI18n } from 'vue-i18n'
import en from '../content/locales/en.json'
import ptBR from '../content/locales/pt-BR.json'

export const LOCALES = ['pt-BR', 'en'] as const
export type Locale = (typeof LOCALES)[number]
const LANG_KEY = 'bocamiuda:v1:lang'

function initialLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(LANG_KEY)
    if (saved === 'pt-BR' || saved === 'en') return saved
  } catch {
    // Storage may be blocked; fall through to the browser language.
  }
  return window.navigator.language.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en'
}

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale(),
  fallbackLocale: 'en',
  messages: { 'pt-BR': ptBR, en },
})

export function setLocale(locale: Locale): void {
  i18n.global.locale.value = locale
  document.documentElement.lang = locale
  try {
    window.localStorage.setItem(LANG_KEY, locale)
  } catch {
    // Not saved; the choice still applies to this visit.
  }
}
