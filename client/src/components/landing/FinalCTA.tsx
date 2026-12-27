import { ArrowRight } from 'lucide-react'
import { ButtonLink } from '../ui/Button'
import { Container } from '../ui/Container'

export function FinalCTA() {
  return (
    <section className="section section--muted" aria-labelledby="final-cta-title">
      <Container>
        <div className="final-cta">
          <div className="final-cta-copy">
            <p className="eyebrow">Your next step starts with a plan</p>
            <h2 id="final-cta-title">Build your career. Powered by intelligence.</h2>
            <p>
              CareerForge AI is in development. Explore the product direction and check back as
              progress is made.
            </p>
          </div>
          <ButtonLink to="/register" size="large">
            Get started <ArrowRight aria-hidden="true" />
          </ButtonLink>
        </div>
      </Container>
    </section>
  )
}
