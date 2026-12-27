import { features } from '../../lib/landingContent'
import { Container } from '../ui/Container'
import { SectionHeading } from '../ui/SectionHeading'

export function Features() {
  return (
    <section id="features" className="section section--muted" aria-labelledby="features-title">
      <Container>
        <SectionHeading
          id="features-title"
          eyebrow="Planned capabilities"
          title="Practical tools for each step forward."
          description="These areas describe the product we are working toward. None of the tools are available yet."
        />
        <div className="feature-list" aria-label="Planned features">
          {features.map(({ title, description, icon: Icon }) => (
            <article className="feature-item" key={title}>
              <span className="feature-icon">
                <Icon aria-hidden="true" />
              </span>
              <h3>{title}</h3>
              <p>{description}</p>
              <span className="coming-soon">Coming soon</span>
            </article>
          ))}
        </div>
      </Container>
    </section>
  )
}
