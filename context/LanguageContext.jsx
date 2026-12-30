'use client'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import ur from '@/constants/i18nUr.js'

/**
 * English or Urdu, chosen per device like light and dark.
 *
 * Kept in a cookie rather than localStorage so app/layout.jsx can render the
 * right language and direction on the server, with no flash of the other one.
 * Text is looked up by its English wording: `t('Take order')`. Anything not yet
 * translated simply stays in English.
 */
const LanguageContext = createContext(null)

const fill = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m) : text)

export function LanguageProvider({ initialLang, baseLocale, baseDirection, children }) {
  const [lang, setLang] = useState(initialLang)

  // The server reads the cookie afresh on a refresh, so take its answer when it
  // changes: the text must never be left behind the page's direction.
  useEffect(() => { setLang(initialLang) }, [initialLang])

  // Another tab may have switched. Catch up on coming back to this one.
  useEffect(() => {
    function sync() {
      if (document.visibilityState !== 'visible') return
      setLang(/(?:^|; )pos-lang=ur(?:;|$)/.test(document.cookie) ? 'ur' : 'en')
    }
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])

  // One place sets the direction, from the same value the text comes from.
  useEffect(() => {
    document.documentElement.lang = lang === 'ur' ? 'ur' : baseLocale
    document.documentElement.dir = lang === 'ur' ? 'rtl' : baseDirection
  }, [lang, initialLang, baseLocale, baseDirection])

  const toggle = useCallback(() => {
    const next = lang === 'ur' ? 'en' : 'ur'
    document.cookie = `pos-lang=${next}; path=/; max-age=31536000; samesite=lax`
    setLang(next)
  }, [lang])

  const t = useCallback(
    (text, vars) => fill((lang === 'ur' && ur[text]) || text, vars),
    [lang],
  )

  const value = useMemo(() => ({ lang, t, toggle }), [lang, t, toggle])
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  return useContext(LanguageContext)
}

export function useT() {
  return useContext(LanguageContext).t
}
