import type { RequestHandler } from 'express'
import type { ParamsDictionary } from 'express-serve-static-core'
import type { ParsedQs } from 'qs'
import { z, type ZodIssue, type ZodType } from 'zod'
import type { ValidationErrorDetail } from '../types/http.js'
import { AppError } from '../utils/AppError.js'

type RequestSection = 'body' | 'query' | 'params'

export type RequestValidationSchemas = {
  body?: ZodType
  query?: ZodType
  params?: ZodType
}

type SchemaFor<Schemas, Section extends RequestSection> =
  Section extends keyof Schemas ? Schemas[Section] : undefined

type ParsedSection<Schema> =
  NonNullable<Schema> extends ZodType
    ? z.output<NonNullable<Schema>>
    : undefined

export type ValidatedRequestData<Schemas extends RequestValidationSchemas> = {
  body: ParsedSection<SchemaFor<Schemas, 'body'>>
  query: ParsedSection<SchemaFor<Schemas, 'query'>>
  params: ParsedSection<SchemaFor<Schemas, 'params'>>
}

export type ValidatedRequestLocals<Schemas extends RequestValidationSchemas> = {
  validated: ValidatedRequestData<Schemas>
}

function isZodType(schema: unknown): schema is ZodType {
  return schema instanceof z.ZodType
}

function unwrapSchema(schema: ZodType): ZodType | undefined {
  let current = schema

  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault ||
    current instanceof z.ZodPrefault ||
    current instanceof z.ZodNonOptional ||
    current instanceof z.ZodCatch
  ) {
    const unwrapped: unknown = current.unwrap()
    if (!isZodType(unwrapped)) {
      return undefined
    }

    current = unwrapped
  }

  return current
}

function isSafeSchemaField(field: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(field) &&
    field !== '__proto__' &&
    field !== 'prototype' &&
    field !== 'constructor' &&
    !/password|token|secret|credential|api.?key|authorization/i.test(field)
}

function safeFieldPath(
  section: RequestSection,
  schema: ZodType,
  path: PropertyKey[],
): string {
  const formattedPath: string[] = [section]
  let current = schema

  for (const segment of path) {
    const unwrapped = unwrapSchema(current)
    if (!unwrapped) {
      return section
    }
    current = unwrapped

    if (current instanceof z.ZodRecord || current instanceof z.ZodMap) {
      formattedPath.push('[*]')
      const valueType: unknown = current.valueType
      if (!isZodType(valueType)) {
        return section
      }
      current = valueType
      continue
    }

    if (current instanceof z.ZodArray) {
      if (typeof segment !== 'number' || !Number.isInteger(segment) || segment < 0) {
        return section
      }

      formattedPath.push(`[${segment}]`)
      const element: unknown = current.element
      if (!isZodType(element)) {
        return section
      }
      current = element
      continue
    }

    if (current instanceof z.ZodObject && typeof segment === 'string') {
      if (!Object.hasOwn(current.shape, segment)) {
        return section
      }

      if (!isSafeSchemaField(segment)) {
        return section
      }

      formattedPath.push(`.${segment}`)
      const fieldSchema: unknown = current.shape[segment as keyof typeof current.shape]
      if (!isZodType(fieldSchema)) {
        return section
      }
      current = fieldSchema
      continue
    }

    return section
  }

  return formattedPath.join('')
}

function safeIssueMessage(issue: ZodIssue): string {
  switch (issue.code) {
    case 'invalid_format':
      return issue.format === 'email' ? 'Invalid email address' : 'Invalid format'
    case 'unrecognized_keys':
      return 'Unrecognized properties are not allowed'
    case 'too_small':
      return issue.origin === 'string'
        ? 'Value is too short'
        : 'Value is below the minimum allowed'
    case 'too_big':
      return issue.origin === 'string'
        ? 'Value is too long'
        : 'Value exceeds the maximum allowed'
    default:
      return 'Invalid value'
  }
}

function toValidationError(
  section: RequestSection,
  schema: ZodType,
  issues: ZodIssue[],
): AppError {
  const details: ValidationErrorDetail[] = issues.map((issue) => ({
    field: safeFieldPath(section, schema, issue.path),
    message: safeIssueMessage(issue),
  }))

  return new AppError(
    'Request validation failed',
    400,
    'VALIDATION_ERROR',
    details,
  )
}

export function validateRequest<const Schemas extends RequestValidationSchemas>(
  schemas: Schemas,
): RequestHandler<
  ParamsDictionary,
  unknown,
  unknown,
  ParsedQs,
  ValidatedRequestLocals<Schemas>
> {
  return async (request, response, next) => {
    const parsedSections: Partial<Record<RequestSection, unknown>> = {}
    let validationError: AppError | undefined

    try {
      for (const section of ['body', 'query', 'params'] as const) {
        const schema = schemas[section]
        if (!schema) {
          continue
        }

        const result = await schema.safeParseAsync(request[section])
        if (!result.success) {
          validationError = toValidationError(section, schema, result.error.issues)
          break
        }

        parsedSections[section] = result.data
      }
    } catch (error: unknown) {
      next(error)
      return
    }

    if (validationError) {
      next(validationError)
      return
    }

    // Each configured section has passed its schema; retain the corresponding inferred output types.
    response.locals.validated = {
      body: parsedSections.body,
      query: parsedSections.query,
      params: parsedSections.params,
    } as ValidatedRequestData<Schemas>

    next()
  }
}
