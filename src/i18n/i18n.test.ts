import { expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { messages } from './messages'

it('defaults to English on a first visit regardless of browser language', async () => {
  localStorage.removeItem('conductron.language')
  const browserLanguage = vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-TW')
  try {
    const { language } = await import('./index')
    expect(language.value).toBe('en')
  } finally {
    browserLanguage.mockRestore()
  }
})

it('uses the saved language and updates translations, document metadata, and storage on switch', async () => {
  vi.resetModules()
  localStorage.setItem('conductron.language', 'zh-Hant')
  const { language, t } = await import('./index')

  expect(language.value).toBe('zh-Hant')
  expect(document.documentElement.lang).toBe('zh-Hant')
  expect(t('retryMeasure', { measure: 3 })).toBe('重練第 3 小節')

  language.value = 'en'
  await nextTick()

  expect(t('retryMeasure', { measure: 3 })).toBe('Retry measure 3')
  expect(document.documentElement.lang).toBe('en')
  expect(document.title).toBe(messages.en.pageTitle)
  expect(localStorage.getItem('conductron.language')).toBe('en')
})

it('keeps interpolation placeholders consistent across translations', () => {
  const placeholders = (message: string) => message.match(/\{\w+\}/g)?.sort() ?? []
  for (const key of Object.keys(messages.en) as Array<keyof typeof messages.en>) {
    expect(placeholders(messages['zh-Hant'][key]), key).toEqual(placeholders(messages.en[key]))
  }
})
