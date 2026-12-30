import { faqs } from '../../lib/landingContent'
import { Container } from '../ui/Container'
import { SectionHeading } from '../ui/SectionHeading'

export function FAQ() {
  return (
    <section className="section" aria-labelledby="faq-title">
      <Container>
        <SectionHeading
          id="faq-title"
          eyebrow="Good to know"
          title="Questions, answered honestly."
          description="Learn how access, PDF import and AI feedback work."
        />
        <div className="faq-list">
          {faqs.map(({ title, description }) => (
            <details className="faq-item" key={title}>
              <summary>{title}</summary>
              <p>{description}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  )
}
