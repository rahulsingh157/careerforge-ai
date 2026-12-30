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
    description: 'Import a text-based PDF or paste resume text. PDF extraction runs in your browser.',
    icon: FileCheck2,
  },
  {
    title: 'Keyword Coverage',
    description: 'See which recognized skills appear in both texts and how the coverage percentage is calculated.',
    icon: ScanSearch,
  },
  {
    title: 'Mock Interview',
    description: 'Answer three questions about your experience and get feedback on each response.',
    icon: MessageSquareText,
  },
  {
    title: 'Saved Reports',
    description: 'Save up to 20 skill plans, AI reviews and interview notes in your account.',
    icon: ListChecks,
  },
  {
    title: 'AI Resume Review',
    description: 'With your permission, Gemini reviews both texts and suggests a resume bullet you can check against your experience.',
    icon: FileText,
  },
  {
    title: 'Skill Gap Analyzer',
    description: 'Find missing keywords and use the action plan to decide what to practice or explain more clearly.',
    icon: BriefcaseBusiness,
  },
]

export const preparationSteps: ContentSection[] = [
  {
    title: 'Start with your resume',
    description: 'Paste the job description and your resume, or import a text-based PDF.',
  },
  {
    title: 'Compare skills',
    description: 'Review the matches and gaps. Add a missing skill only when you can back it up with experience.',
  },
  {
    title: 'Practice your answer',
    description: 'Use the interview question from your AI review, then save feedback to revisit later.',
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
    title: 'How do I access the workspace?',
    description:
      'The workspace is live by invitation. Register with your invited email, follow the verification link and choose a password. Returning users can sign in directly.',
  },
  {
    title: 'Who is CareerForge AI for?',
    description:
      'Students and job seekers can use it to compare a resume with a role and practice explaining their work.',
  },
  {
    title: 'Can I import a PDF resume?',
    description:
      'Yes. Import a text-based PDF up to 5 MB and 10 pages, or paste your resume. The PDF stays in your browser.',
  },
  {
    title: 'Does CareerForge AI provide an ATS score?',
    description:
      'No. Keyword coverage counts the recognized job skills mentioned in your resume. It cannot predict how an employer will evaluate your application.',
  },
  {
    title: 'What information goes to Gemini?',
    description:
      'After you confirm, an AI review sends your resume text and job description to Gemini. Interview feedback sends the round, question and answer. Use synthetic or fully anonymized examples only.',
  },
]
