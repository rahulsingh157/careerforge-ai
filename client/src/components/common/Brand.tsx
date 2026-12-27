import { Link } from 'react-router-dom'

type BrandProps = {
  onNavigate?: () => void
}

export function Brand({ onNavigate }: BrandProps) {
  return (
    <Link className="brand" to="/" aria-label="CareerForge AI home" onClick={onNavigate}>
      <svg className="brand-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <path
          d="M29.5 10.5H18a9.5 9.5 0 1 0 9.1 12.2M15 20h15v14"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="29.5" cy="10.5" r="2" fill="currentColor" />
      </svg>
      <span className="brand-name">CareerForge AI</span>
    </Link>
  )
}
