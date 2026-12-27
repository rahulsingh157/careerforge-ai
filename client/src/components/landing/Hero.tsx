import { motion } from 'motion/react'
import { ArrowDown, ArrowRight, Check, FileText, ListChecks, Sparkles } from 'lucide-react'
import { ButtonLink } from '../ui/Button'
import { Container } from '../ui/Container'

function DashboardPreview() {
  return (
    <div className="dashboard-preview" aria-label="Illustrative product preview, not live">
      <div className="preview-topbar">
        <div className="preview-window-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span className="preview-kicker">Illustrative preview · not a live product</span>
      </div>
      <div className="preview-shell">
        <div className="preview-rail" aria-hidden="true">
          <span className="preview-rail-mark" />
          <span className="preview-rail-line" />
          <span className="preview-rail-line" />
          <span className="preview-rail-line" />
        </div>
        <div className="preview-content">
          <div className="preview-title-row">
            <div>
              <span className="preview-label">EXAMPLE WORKSPACE</span>
              <h2>Your career overview</h2>
            </div>
            <span className="preview-sample-tag">Illustrative</span>
          </div>
          <p className="preview-message">An example of how preparation could come together.</p>
          <div className="preview-grid">
            <article className="preview-card">
              <div className="preview-card-heading">
                <FileText aria-hidden="true" />
                <strong>Resume notes</strong>
                <span className="preview-example">Example</span>
              </div>
              <div className="preview-line preview-line--long" />
              <div className="preview-line preview-line--medium" />
              <div className="preview-line preview-line--short" />
            </article>
            <article className="preview-card">
              <div className="preview-card-heading">
                <Sparkles aria-hidden="true" />
                <strong>Role direction</strong>
                <span className="preview-example">Example</span>
              </div>
              <p>Explore skills and experience relevant to a goal.</p>
            </article>
            <article className="preview-card preview-card--wide">
              <div className="preview-card-heading">
                <ListChecks aria-hidden="true" />
                <strong>Preparation plan</strong>
                <span className="preview-example">Example</span>
              </div>
              <div className="preview-line preview-line--accent preview-line--long" />
              <div className="preview-line preview-line--medium" />
            </article>
          </div>
          <p className="preview-sample-caption">
            Sample interface only. No account data or working tools are shown.
          </p>
        </div>
      </div>
    </div>
  )
}

export function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <Container className="hero-layout">
        <div className="hero-copy">
          <p className="eyebrow">Career preparation, with more direction</p>
          <h1 id="hero-title">
            Get job-ready with a <span>clearer</span> career plan.
          </h1>
          <p className="hero-description">
            CareerForge AI is being built to help students and job seekers prepare for their next
            opportunity with more focus and confidence.
          </p>
          <div className="hero-actions">
            <ButtonLink to="/register" size="large">
              Get started <ArrowRight aria-hidden="true" />
            </ButtonLink>
            <ButtonLink to="/#how-it-works" variant="secondary" size="large">
              How it works <ArrowDown aria-hidden="true" />
            </ButtonLink>
          </div>
          <p className="hero-note">
            <Check aria-hidden="true" /> In development. Sign-up is not available yet.
          </p>
        </div>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, ease: 'easeOut' }}
        >
          <DashboardPreview />
        </motion.div>
      </Container>
    </section>
  )
}
