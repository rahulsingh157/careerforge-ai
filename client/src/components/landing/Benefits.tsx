import { benefits } from '../../lib/landingContent'
import { Container } from '../ui/Container'
import { SectionHeading } from '../ui/SectionHeading'

export function Benefits() {
  return (
    <section className="section section--muted" aria-labelledby="benefits-title">
      <Container className="benefits-layout">
        <SectionHeading
          id="benefits-title"
          eyebrow="Built around your next step"
          title="Preparation that starts with where you are."
          description="Career goals look different for everyone. The aim is to make the process feel more considered, useful, and within reach."
        />
        <ol className="benefit-list">
          {benefits.map(({ title, description }, index) => (
            <li className="benefit-item" key={title}>
              <span className="benefit-number" aria-hidden="true">
                0{index + 1}
              </span>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  )
}
