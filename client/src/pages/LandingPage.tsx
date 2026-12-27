import { Benefits } from '../components/landing/Benefits'
import { FAQ } from '../components/landing/FAQ'
import { Features } from '../components/landing/Features'
import { FinalCTA } from '../components/landing/FinalCTA'
import { Hero } from '../components/landing/Hero'
import { HowItWorks } from '../components/landing/HowItWorks'

export function LandingPage() {
  return (
    <>
      <Hero />
      <Features />
      <HowItWorks />
      <Benefits />
      <FAQ />
      <FinalCTA />
    </>
  )
}
