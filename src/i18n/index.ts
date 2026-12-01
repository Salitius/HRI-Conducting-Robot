import { ref, watch } from 'vue'
import { messages, type MessageKey } from './messages'

export type { MessageKey } from './messages'

type Language = keyof typeof messages
const storageKey = 'conductron.language'

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'en' || saved === 'zh-Hant') return saved
  } catch {
    // Storage may be unavailable in a restricted browser.
  }

  const preferred = navigator.language
  return /^zh(?:-Hant\b|-(?:TW|HK|MO)\b)/i.test(preferred) ? 'zh-Hant' : 'en'
}

export const language = ref<Language>(initialLanguage())

export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  return messages[language.value][key].replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  )
}

function updateDocument(): void {
  document.documentElement.lang = language.value
  document.title = t('pageTitle')
}

updateDocument()
watch(language, (value) => {
  updateDocument()
  try {
    localStorage.setItem(storageKey, value)
  } catch {
    // Language switching still works for the current page.
  }
})
