import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

function getInitialTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme)

  useEffect(() => {
    if (localStorage.getItem('careerforge-theme')) return

    const systemPreference = window.matchMedia('(prefers-color-scheme: dark)')
    const handlePreferenceChange = (event: MediaQueryListEvent) => {
      if (localStorage.getItem('careerforge-theme')) return

      const nextTheme = event.matches ? 'dark' : 'light'
      document.documentElement.dataset.theme = nextTheme
      setTheme(nextTheme)
    }

    systemPreference.addEventListener('change', handlePreferenceChange)
    return () => systemPreference.removeEventListener('change', handlePreferenceChange)
  }, [])

  function toggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = nextTheme
    localStorage.setItem('careerforge-theme', nextTheme)
    setTheme(nextTheme)
  }

  return { theme, toggleTheme }
}
