import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

type SectionHeadingProps = {
  id?: string
  eyebrow?: string
  title: string
  description?: string
  align?: 'left' | 'center'
  children?: ReactNode
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  align = 'left',
  children,
}: SectionHeadingProps) {
  return (
    <div className={cn('section-heading', align === 'center' && 'section-heading--center')}>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h2 id={id}>{title}</h2>
      {description && <p>{description}</p>}
      {children}
    </div>
  )
}
