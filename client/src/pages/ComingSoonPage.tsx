import { Link } from 'react-router-dom'
import { ButtonLink } from '../components/ui/Button'
import { Container } from '../components/ui/Container'

type ComingSoonPageProps = {
  title: string
}

export function ComingSoonPage({ title }: ComingSoonPageProps) {
  return (
    <Container className="placeholder-page">
      <p className="eyebrow">CareerForge AI is in development</p>
      <span className="coming-soon-banner">Coming soon</span>
      <h1>{title} is not available yet.</h1>
      <p>
        This page is a placeholder. No account, dashboard, or legal service is available here yet.
        We’ll update this page when the related functionality is ready.
      </p>
      <div className="placeholder-links">
        <ButtonLink to="/" size="small">
          Back to home
        </ButtonLink>
        <Link to="/#features">Explore planned features</Link>
      </div>
    </Container>
  )
}
