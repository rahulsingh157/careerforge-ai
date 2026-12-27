import { motion } from 'motion/react'
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  LayoutDashboard,
  ListChecks,
  MessageSquareText,
} from 'lucide-react'
import { ButtonLink } from '../ui/Button'
import { Container } from '../ui/Container'

function DashboardPreview() {
  return (
    <div className="dashboard-preview" aria-label="Career preparation dashboard preview">
      <div className="preview-topbar">
        <div className="preview-window-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span className="preview-kicker">Illustrative preview · not a working product</span>
      </div>
      <div className="preview-shell">
        <div className="preview-rail" aria-hidden="true">
          <LayoutDashboard
            className="preview-rail-icon preview-rail-icon--active"
            aria-hidden="true"
            focusable="false"
          />
          <FileText className="preview-rail-icon" aria-hidden="true" focusable="false" />
          <MessageSquareText className="preview-rail-icon" aria-hidden="true" focusable="false" />
          <BookOpen className="preview-rail-icon" aria-hidden="true" focusable="false" />
        </div>
        <div className="preview-content">
          <div className="preview-title-row">
            <div>
              <span className="preview-label">CAREER PREPARATION</span>
              <h2>Your career overview</h2>
            </div>
          </div>
          <p className="preview-message">A planned view of your preparation.</p>
          <div className="preview-grid">
            <article className="preview-card preview-card--wide">
              <div className="preview-card-heading">
                <ListChecks aria-hidden="true" />
                <strong>Resume checklist</strong>
              </div>
              <ul className="preview-list">
                <li>Add measurable outcomes</li>
                <li>Tailor skills to the role</li>
              </ul>
            </article>
            <article className="preview-card">
              <div className="preview-card-heading">
                <MessageSquareText aria-hidden="true" />
                <strong>Interview practice</strong>
              </div>
              <p>Explain a project you built</p>
            </article>
            <article className="preview-card">
              <div className="preview-card-heading">
                <BookOpen aria-hidden="true" />
                <strong>Skill development</strong>
              </div>
              <p>Next to learn: REST API testing</p>
            </article>
          </div>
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
