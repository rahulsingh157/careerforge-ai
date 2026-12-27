import { preparationSteps } from '../../lib/landingContent'
import { Container } from '../ui/Container'
import { SectionHeading } from '../ui/SectionHeading'

export function HowItWorks() {
  return (
    <section id="how-it-works" className="section" aria-labelledby="how-it-works-title">
      <Container>
        <SectionHeading
          id="how-it-works-title"
          eyebrow="A thoughtful process"
          title="A clearer path from resume to readiness."
          description="The intended experience is simple by design. Each step is planned, not functional yet."
        />
        <ol className="steps">
          {preparationSteps.map(({ title, description }) => (
            <li className="step" key={title}>
              <span className="step-number" aria-hidden="true" />
              <h3>{title}</h3>
              <p>{description}</p>
              <span className="step-status">Planned · Coming soon</span>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  )
}
