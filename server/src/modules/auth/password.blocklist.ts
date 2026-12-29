import {
  normalizePasswordInput,
  PasswordPolicyError,
  validateNewPassword,
} from './password.policy.js'

const PASSWORD_BLOCKED_ERROR_CODE = 'PASSWORD_BLOCKED'
const PASSWORD_BLOCKED_ERROR_MESSAGE = 'Choose a different password'
const SCREENING_UNAVAILABLE_ERROR_CODE = 'PASSWORD_SCREENING_UNAVAILABLE'
const SCREENING_UNAVAILABLE_ERROR_MESSAGE = 'Password screening is unavailable'

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

export class PasswordBlockedError extends Error {
  readonly code = PASSWORD_BLOCKED_ERROR_CODE

  constructor() {
    super(PASSWORD_BLOCKED_ERROR_MESSAGE)
    this.name = 'PasswordBlockedError'
  }
}

export class PasswordScreeningUnavailableError extends Error {
  readonly code = SCREENING_UNAVAILABLE_ERROR_CODE

  constructor() {
    super(SCREENING_UNAVAILABLE_ERROR_MESSAGE)
    this.name = 'PasswordScreeningUnavailableError'
  }
}

export class PasswordBlocklist {
  readonly #entries: ReadonlySet<string>

  constructor(entries: unknown) {
    if (!isUnknownArray(entries) || entries.length === 0) {
      throw new PasswordScreeningUnavailableError()
    }

    const normalizedEntries = new Set<string>()
    for (const entry of entries) {
      if (typeof entry !== 'string') {
        throw new PasswordScreeningUnavailableError()
      }

      try {
        normalizedEntries.add(normalizePasswordInput(entry))
      } catch (error) {
        if (error instanceof PasswordPolicyError) {
          throw new PasswordScreeningUnavailableError()
        }

        throw error
      }
    }

    if (normalizedEntries.size === 0) {
      throw new PasswordScreeningUnavailableError()
    }

    this.#entries = normalizedEntries
    Object.freeze(this)
  }

  containsNormalizedPassword(password: string): boolean {
    return this.#entries.has(password)
  }
}

export function screenNewPassword(
  input: unknown,
  blocklist: PasswordBlocklist | null | undefined,
): string {
  if (!(blocklist instanceof PasswordBlocklist)) {
    throw new PasswordScreeningUnavailableError()
  }

  const normalizedPassword = validateNewPassword(input)
  if (blocklist.containsNormalizedPassword(normalizedPassword)) {
    throw new PasswordBlockedError()
  }

  return normalizedPassword
}
