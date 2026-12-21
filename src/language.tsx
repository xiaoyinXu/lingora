import React, { createContext, useContext, useEffect, useState } from 'react'
import {
  defaultLanguage,
  translate,
  localizeMessage,
  type Language,
  type Message,
} from '../desktop/language'

export const LanguageContext = createContext<Language>(defaultLanguage)
export function useLanguage() {
  const language = useContext(LanguageContext)
  return {
    language,
    t: (key: Message) => translate(language, key),
    message: (text: string) => localizeMessage(language, text),
  }
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguage] = useState<Language>()
  useEffect(() => {
    let active = true
    const off = window.lingora.onLanguage((next) => {
      active = false
      setLanguage(next)
    })
    window.lingora.language().then((next) => {
      if (active) setLanguage(next)
    })
    return () => {
      active = false
      off()
    }
  }, [])
  useEffect(() => {
    if (language) {
      document.documentElement.lang = language
      document.title = language === 'en' ? 'Lingora' : 'Lingora · 语屿'
    }
  }, [language])
  return language ? (
    <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>
  ) : null
}
