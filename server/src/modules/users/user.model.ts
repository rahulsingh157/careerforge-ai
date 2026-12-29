import {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose'
import {
  EmailNormalizationError,
  normalizeEmail,
} from './user.normalization.js'

const ACCOUNT_STATUSES = ['pending', 'active', 'disabled'] as const

const EMAIL_REQUIRED_MESSAGE = 'Email address is required'
const EMAIL_CANONICAL_MESSAGE = 'Email address must be canonical'
const PASSWORD_HASH_MESSAGE = 'Password hash must be nonblank'
const STATUS_REQUIRED_MESSAGE = 'Account status is required'
const STATUS_ENUM_MESSAGE = 'Account status is invalid'
const AUTH_VERSION_MESSAGE = 'Authentication version must be a nonnegative safe integer'
const PARTIAL_STATE_MESSAGE =
  'Account state cannot be validated from a partial document'
const PENDING_CREDENTIAL_MESSAGE =
  'Pending accounts cannot have credentials or verification timestamps'
const ACTIVE_CREDENTIAL_MESSAGE =
  'Active accounts require credentials and valid timestamps'
const DISABLED_CREDENTIAL_MESSAGE =
  'Disabled accounts require retained credentials and valid timestamps'
const PENDING_VERSION_MESSAGE =
  'Pending accounts must have an authentication version of zero'

const ACCOUNT_STATE_FIELDS = [
  'passwordHash',
  'emailVerifiedAt',
  'status',
  'passwordChangedAt',
  'authVersion',
] as const

const SENSITIVE_SERIALIZATION_FIELDS = [
  'passwordHash',
  'authVersion',
  'passwordChangedAt',
  '__v',
] as const

function removeSensitiveSerializationFields(
  _document: unknown,
  serialized: object,
): object {
  for (const field of SENSITIVE_SERIALIZATION_FIELDS) {
    Reflect.deleteProperty(serialized, field)
  }

  return serialized
}

function isCanonicalEmail(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false
  }

  try {
    return normalizeEmail(value) === value
  } catch (error) {
    if (error instanceof EmailNormalizationError) {
      return false
    }

    throw error
  }
}

function isNonblankPasswordHash(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isValidTimestamp(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function isValidAuthVersion(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
}

const userSchema = new Schema({
  emailNormalized: {
    type: String,
    required: [true, EMAIL_REQUIRED_MESSAGE],
    validate: {
      validator: isCanonicalEmail,
      message: EMAIL_CANONICAL_MESSAGE,
    },
  },
  passwordHash: {
    type: String,
    required: false,
    select: false,
    validate: {
      validator: (value: unknown) =>
        value === undefined || isNonblankPasswordHash(value),
      message: PASSWORD_HASH_MESSAGE,
    },
  },
  emailVerifiedAt: {
    type: Date,
    default: null,
  },
  status: {
    type: String,
    required: [true, STATUS_REQUIRED_MESSAGE],
    enum: {
      values: ACCOUNT_STATUSES,
      message: STATUS_ENUM_MESSAGE,
    },
    default: 'pending',
  },
  authVersion: {
    type: Number,
    required: true,
    min: [0, AUTH_VERSION_MESSAGE],
    validate: {
      validator: isValidAuthVersion,
      message: AUTH_VERSION_MESSAGE,
    },
    default: 0,
  },
  passwordChangedAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
  toJSON: {
    transform: removeSensitiveSerializationFields,
  },
  toObject: {
    transform: removeSensitiveSerializationFields,
  },
})

userSchema.index(
  { emailNormalized: 1 },
  {
    unique: true,
    name: 'uniq_users_email_normalized',
    collation: { locale: 'simple' },
  },
)

export type UserSchemaFields = InferSchemaType<typeof userSchema>
export type UserDocument = HydratedDocument<UserSchemaFields>

function isAccountStateAvailable(document: UserDocument): boolean {
  return document.isNew ||
    ACCOUNT_STATE_FIELDS.every((field) =>
      document.isSelected(field) || document.isModified(field)
    )
}

function hasAccountStateChanges(document: UserDocument): boolean {
  return ACCOUNT_STATE_FIELDS.some((field) => document.isModified(field))
}

function invalidate(
  document: UserDocument,
  path: string,
  message: string,
): void {
  document.invalidate(path, message)
}

function validateActiveOrDisabledState(
  document: UserDocument,
  message: string,
): void {
  if (!isNonblankPasswordHash(document.passwordHash)) {
    invalidate(document, 'passwordHash', PASSWORD_HASH_MESSAGE)
  }

  if (!isValidTimestamp(document.emailVerifiedAt)) {
    invalidate(document, 'emailVerifiedAt', message)
  }

  if (!isValidTimestamp(document.passwordChangedAt)) {
    invalidate(document, 'passwordChangedAt', message)
  }
}

function validateAccountState(document: UserDocument): void {
  const stateAvailable = isAccountStateAvailable(document)
  if (
    !document.isNew &&
    !hasAccountStateChanges(document) &&
    !stateAvailable
  ) {
    return
  }

  if (!stateAvailable) {
    invalidate(document, 'status', PARTIAL_STATE_MESSAGE)
    return
  }

  if (!isValidAuthVersion(document.authVersion)) {
    invalidate(document, 'authVersion', AUTH_VERSION_MESSAGE)
  }

  switch (document.status) {
    case 'pending':
      if (
        document.passwordHash !== undefined ||
        document.emailVerifiedAt !== null ||
        document.passwordChangedAt !== null
      ) {
        invalidate(document, 'status', PENDING_CREDENTIAL_MESSAGE)
      }

      if (document.authVersion !== 0) {
        invalidate(document, 'authVersion', PENDING_VERSION_MESSAGE)
      }
      break
    case 'active':
      validateActiveOrDisabledState(document, ACTIVE_CREDENTIAL_MESSAGE)
      break
    case 'disabled':
      validateActiveOrDisabledState(document, DISABLED_CREDENTIAL_MESSAGE)
      break
    default:
      invalidate(document, 'status', STATUS_ENUM_MESSAGE)
  }
}

userSchema.pre('validate', function validateUserAccountState(
  this: UserDocument,
) {
  validateAccountState(this)
})

export const User = model<UserSchemaFields>('User', userSchema)
