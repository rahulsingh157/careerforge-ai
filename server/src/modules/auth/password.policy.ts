const MAX_RAW_PASSWORD_CODE_UNITS = 1_024
const MAX_NORMALIZED_PASSWORD_UTF8_BYTES = 512
const MIN_NEW_PASSWORD_CODE_POINTS = 15
const MAX_NEW_PASSWORD_CODE_POINTS = 128
const PASSWORD_POLICY_ERROR_CODE = 'INVALID_PASSWORD_INPUT'
const PASSWORD_POLICY_ERROR_MESSAGE = 'Password input is invalid'

const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u

export class PasswordPolicyError extends Error {
  readonly code = PASSWORD_POLICY_ERROR_CODE

  constructor() {
    super(PASSWORD_POLICY_ERROR_MESSAGE)
    this.name = 'PasswordPolicyError'
  }
}

function isWellFormedUnicode(input: string): boolean {
  for (let index = 0; index < input.length; index += 1) {
    const codeUnit = input.charCodeAt(index)

    if (codeUnit >= 0xD800 && codeUnit <= 0xDBFF) {
      if (index + 1 >= input.length) {
        return false
      }

      const nextCodeUnit = input.charCodeAt(index + 1)
      if (nextCodeUnit < 0xDC00 || nextCodeUnit > 0xDFFF) {
        return false
      }

      index += 1
    } else if (codeUnit >= 0xDC00 && codeUnit <= 0xDFFF) {
      return false
    }
  }

  return true
}

export function normalizePasswordInput(input: unknown): string {
  if (typeof input !== 'string' || input.length === 0) {
    throw new PasswordPolicyError()
  }

  if (input.length > MAX_RAW_PASSWORD_CODE_UNITS) {
    throw new PasswordPolicyError()
  }

  if (!isWellFormedUnicode(input) || CONTROL_CHARACTER_PATTERN.test(input)) {
    throw new PasswordPolicyError()
  }

  const normalizedInput = input.normalize('NFC')
  if (Buffer.byteLength(normalizedInput, 'utf8') > MAX_NORMALIZED_PASSWORD_UTF8_BYTES) {
    throw new PasswordPolicyError()
  }

  return normalizedInput
}

export function validateNewPassword(input: unknown): string {
  const normalizedPassword = normalizePasswordInput(input)
  const codePointCount = Array.from(normalizedPassword).length

  if (
    codePointCount < MIN_NEW_PASSWORD_CODE_POINTS ||
    codePointCount > MAX_NEW_PASSWORD_CODE_POINTS
  ) {
    throw new PasswordPolicyError()
  }

  return normalizedPassword
}
