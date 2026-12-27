import {
  BriefcaseBusiness,
  FileCheck2,
  FileText,
  ListChecks,
  MessageSquareText,
  ScanSearch,
} from 'lucide-react'
import type { ComingSoonFeature, ContentSection } from '../types/content'

export const features: ComingSoonFeature[] = [
  {
    title: 'Resume Analyzer',
    description: 'A planned way to review resume structure, clarity, and role-relevant details.',
    icon: FileCheck2,
  },
  {
    title: 'Resume-to-Job Compatibility',
    description: 'A planned comparison to help connect a resume with a specific job description.',
    icon: ScanSearch,
  },
  {
    title: 'Mock Interview',
    description: 'A planned space to practice interview questions and organize your preparation.',
    icon: MessageSquareText,
  },
  {
    title: 'Application Tracker',
    description: 'A planned way to keep job applications and next steps organized in one place.',
    icon: ListChecks,
  },
  {
    title: 'Resume Builder',
    description: 'A planned guided editor for turning experience into clear, focused resume content.',
    icon: FileText,
  },
  {
    title: 'Skill Gap Analyzer',
    description: 'A planned view of skills to develop for the roles you want to pursue.',
    icon: BriefcaseBusiness,
  },
]

export const preparationSteps: ContentSection[] = [
  {
    title: 'Start with your resume',
    description: 'Bring the experience and strengths you already have into focus.',
  },
  {
    title: 'Understand your readiness',
    description: 'See a clearer picture of how your preparation aligns with your career goals.',
  },
  {
    title: 'Improve with intention',
    description: 'Choose practical next steps and keep your preparation moving forward.',
  },
]

export const benefits: ContentSection[] = [
  {
    title: 'A steadier start for students',
    description:
      'Make the move from coursework, projects, and first experiences toward a confident job search.',
  },
  {
    title: 'More direction for job seekers',
    description:
      'Bring focus to your next step when changing roles, returning to work, or exploring a new path.',
  },
  {
    title: 'Preparation shaped around you',
    description:
      'Keep your goals and context at the center instead of following a one-size-fits-all checklist.',
  },
  {
    title: 'Feedback you can act on',
    description:
      'Turn broad career questions into clear areas to consider and practical ways to improve.',
  },
]

export const faqs: ContentSection[] = [
  {
    title: 'Is CareerForge AI available yet?',
    description:
      'Not yet. CareerForge AI is in development, and the features described on this page are planned rather than available. Sign-up and login are placeholders for now.',
  },
  {
    title: 'Who is CareerForge AI being built for?',
    description:
      'It is being designed for students and job seekers who want more structure as they prepare for career opportunities.',
  },
  {
    title: 'Can I upload a resume today?',
    description:
      'No. Resume upload and analysis are not implemented. This page is an introduction to the planned product, not an operating resume service.',
  },
  {
    title: 'Does CareerForge AI provide an ATS score?',
    description:
      'No ATS scoring is available. If an estimate is introduced in the future, it should be clearly identified as an estimate rather than a hiring outcome.',
  },
  {
    title: 'When will the planned tools launch?',
    description:
      'A launch date has not been announced. The site will be updated when availability details are confirmed.',
  },
]
