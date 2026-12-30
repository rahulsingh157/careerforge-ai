import { features } from '../../lib/landingContent'
import { Container } from '../ui/Container'
import { SectionHeading } from '../ui/SectionHeading'

export function Features() {
  return (
    <section id="features" className="section section--muted" aria-labelledby="features-title">
      <Container>
        <SectionHeading
          id="features-title"
          eyebrow="Workspace tools"
          title="Practical tools for each step forward."
          description="Start with a local keyword check. Choose an AI review or an interview round when you want more feedback."
        />
        <div className="feature-list" aria-label="Workspace features">
          {features.map(({ title, description, icon: Icon }) => (
            <article className="feature-item" key={title}>
              <span className="feature-icon">
                <Icon aria-hidden="true" />
              </span>
              <h3>{title}</h3>
              <p>{description}</p>
              <span className="coming-soon">Available</span>
            </article>
          ))}
        </div>
      </Container>
    </section>
  )
}
