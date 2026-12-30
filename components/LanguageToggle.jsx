'use client'
import { useLanguage } from '@/context/LanguageContext.jsx'

/** Sits beside the theme switch. Each language is offered in its own script. */
export default function LanguageToggle() {
  const { lang, toggle } = useLanguage()
  const next = lang === 'ur' ? 'en' : 'ur'
  return (
    <button type="button" className="side-nav-theme lang-toggle" onClick={toggle}>
      <span aria-hidden="true">🌐</span>
      <span lang={next}>{next === 'ur' ? 'اردو' : 'English'}</span>
    </button>
  )
}
