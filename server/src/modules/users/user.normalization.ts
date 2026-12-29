import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'

const MAX_RAW_EMAIL_LENGTH = 1_024
const MAX_LOCAL_PART_LENGTH = 64
const MAX_DOMAIN_LABEL_LENGTH = 63
const MAX_DOMAIN_LENGTH = 253
const MAX_EMAIL_LENGTH = 254

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u
const WHITESPACE_PATTERN = /\s/u
const DOT_ATOM_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/u
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u
const NUMERIC_DOTTED_DOMAIN_PATTERN = /^[0-9]+(?:\.[0-9]+)+$/u

const URL_SYNTAX_CHARACTERS = [
  ':',
  '/',
  '\\',
  '?',
  '#',
  '%',
  '[',
  ']',
  '@',
] as const

export class EmailNormalizationError extends Error {
  readonly code = 'INVALID_EMAIL'

  constructor() {
    super('Email address is invalid')
    this.name = 'EmailNormalizationError'
  }
}

function isValidLocalPart(localPart: string): boolean {
  return localPart.length <= MAX_LOCAL_PART_LENGTH &&
    DOT_ATOM_PATTERN.test(localPart)
}

function hasUrlSyntax(domain: string): boolean {
  return URL_SYNTAX_CHARACTERS.some((character) => domain.includes(character))
}

function isNumericDottedDomain(domain: string): boolean {
  return NUMERIC_DOTTED_DOMAIN_PATTERN.test(domain)
}

function isValidCanonicalDomain(domain: string): boolean {
  if (
    domain.length > MAX_DOMAIN_LENGTH ||
    isIP(domain) !== 0 ||
    isNumericDottedDomain(domain)
  ) {
    return false
  }

  const labels = domain.split('.')
  if (labels.length < 2) {
    return false
  }

  return labels.every((label) =>
    label.length > 0 &&
    label.length <= MAX_DOMAIN_LABEL_LENGTH &&
    DOMAIN_LABEL_PATTERN.test(label)
  )
}

export function normalizeEmail(input: unknown): string {
  if (
    typeof input !== 'string' ||
    input.length === 0 ||
    input.length > MAX_RAW_EMAIL_LENGTH ||
    CONTROL_CHARACTER_PATTERN.test(input)
  ) {
    throw new EmailNormalizationError()
  }

  const trimmedInput = input.trim()
  if (trimmedInput.length === 0 || WHITESPACE_PATTERN.test(trimmedInput)) {
    throw new EmailNormalizationError()
  }

  const separatorIndex = trimmedInput.indexOf('@')
  if (
    separatorIndex <= 0 ||
    separatorIndex !== trimmedInput.lastIndexOf('@') ||
    separatorIndex === trimmedInput.length - 1
  ) {
    throw new EmailNormalizationError()
  }

  const localPart = trimmedInput.slice(0, separatorIndex)
  const domain = trimmedInput.slice(separatorIndex + 1)

  if (!isValidLocalPart(localPart) || hasUrlSyntax(domain)) {
    throw new EmailNormalizationError()
  }

  if (isIP(domain) !== 0 || isNumericDottedDomain(domain)) {
    throw new EmailNormalizationError()
  }

  const canonicalDomain = domainToASCII(domain).toLowerCase()
  if (!isValidCanonicalDomain(canonicalDomain)) {
    throw new EmailNormalizationError()
  }

  const normalizedEmail = `${localPart}@${canonicalDomain}`
  if (normalizedEmail.length > MAX_EMAIL_LENGTH) {
    throw new EmailNormalizationError()
  }

  return normalizedEmail
}
