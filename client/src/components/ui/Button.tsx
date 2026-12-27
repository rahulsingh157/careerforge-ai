import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes, AnchorHTMLAttributes } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { cn } from '../../lib/cn'

const buttonStyles = cva(
  'button-link inline-flex items-center justify-center gap-2 rounded-[10px] border border-transparent font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'button-link--primary bg-[var(--button-fill)] text-white hover:bg-[#6d28d9]',
        secondary:
          'button-link--secondary border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]',
      },
      size: {
        small: 'button-link--small min-h-10 px-4 text-[0.825rem]',
        medium: 'button-link--medium min-h-12 px-5 text-sm',
        large: 'button-link--large min-h-[3.4rem] px-[1.35rem] text-sm',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'medium',
    },
  },
)

type ButtonVariantProps = VariantProps<typeof buttonStyles>

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & ButtonVariantProps

type ButtonLinkProps = LinkProps & ButtonVariantProps

type ExternalButtonLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & ButtonVariantProps

export function Button({ className, size, variant, ...props }: ButtonProps) {
  return <button className={cn(buttonStyles({ className, size, variant }))} {...props} />
}

export function ButtonLink({ className, size, variant, ...props }: ButtonLinkProps) {
  return <Link className={cn(buttonStyles({ className, size, variant }))} {...props} />
}

export function ExternalButtonLink({
  className,
  size,
  variant,
  ...props
}: ExternalButtonLinkProps) {
  return <a className={cn(buttonStyles({ className, size, variant }))} {...props} />
}
