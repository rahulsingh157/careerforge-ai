import { Link } from 'react-router-dom'
import { GITHUB_REPOSITORY_URL } from '../../lib/config'
import { Brand } from '../common/Brand'
import { Container } from '../ui/Container'

const currentYear = new Date().getFullYear()

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <Container>
        <div className="footer-main">
          <div>
            <Brand />
            <p className="footer-brand-copy">
              Resume analysis and interview practice for students and job seekers.
            </p>
          </div>
          <nav className="footer-links" aria-label="Footer navigation">
            <Link to="/#features">Features</Link>
            <Link to="/#how-it-works">How it works</Link>
            <a href={GITHUB_REPOSITORY_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
          </nav>
        </div>
        <div className="footer-bottom">
          <p>© {currentYear} CareerForge AI</p>
          <p>Workspace access by invitation</p>
        </div>
      </Container>
    </footer>
  )
}
