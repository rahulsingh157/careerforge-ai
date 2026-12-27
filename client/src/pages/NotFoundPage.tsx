import { Link } from 'react-router-dom'
import { ButtonLink } from '../components/ui/Button'
import { Container } from '../components/ui/Container'

export function NotFoundPage() {
  return (
    <Container className="not-found-page">
      <p className="eyebrow">404 · Page not found</p>
      <h1>This page isn’t part of the plan.</h1>
      <p>The address may be outdated, or the page may not exist yet.</p>
      <ButtonLink to="/">Return to CareerForge AI</ButtonLink>
      <Link to="/#features">Explore planned features</Link>
    </Container>
  )
}
