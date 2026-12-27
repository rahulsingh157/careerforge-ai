import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Menu, Moon, Sun, X } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme'
import { ButtonLink } from '../ui/Button'
import { Container } from '../ui/Container'
import { Brand } from '../common/Brand'

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { theme, toggleTheme } = useTheme()
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuOpen) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [menuOpen])

  function closeMenu() {
    setMenuOpen(false)
  }

  return (
    <header className="site-header">
      <Container className="header-inner">
        <Brand onNavigate={closeMenu} />
        <nav
          id="primary-navigation"
          className={`header-nav${menuOpen ? ' header-nav--open' : ''}`}
          aria-label="Main navigation"
        >
          <div className="header-nav-center">
            <Link to="/#features" onClick={closeMenu}>
              Features
            </Link>
            <Link to="/#how-it-works" onClick={closeMenu}>
              How it works
            </Link>
          </div>
          <div className="header-nav-right">
            <Link to="/login" onClick={closeMenu}>
              Login
            </Link>
            <ButtonLink to="/register" size="small" onClick={closeMenu}>
              Get started
            </ButtonLink>
          </div>
        </nav>
        <div className="header-actions">
          <button
            className="icon-button"
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
          <button
            ref={menuButtonRef}
            className="menu-toggle"
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </Container>
    </header>
  )
}
