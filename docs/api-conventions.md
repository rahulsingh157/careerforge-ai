# REST API conventions

## Routes and resources

Application endpoints use the `/api` prefix. Use plural, resource-oriented
names such as `/api/resumes` and `/api/interviews`; identify an individual
resource with its path parameter, for example `/api/resumes/:resumeId`. Keep
existing paths unchanged. The health endpoints are intentional exceptions to
resource naming and retain their existing response contracts.

## HTTP methods

- `GET` reads a resource or collection and must not mutate server state.
- `POST` creates a resource or performs a non-idempotent operation; return
  `201 Created` and a `Location` header when a resource is created.
- `PUT` replaces a resource and should be idempotent.
- `PATCH` applies a partial update.
- `DELETE` removes a resource; use `204 No Content` when no response body is
  needed.

## Responses and status codes

For future resource endpoints, use a consistent success envelope:

```json
{ "success": true, "data": {} }
```

Errors use the existing envelope:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      { "field": "body.email", "message": "Invalid email address" }
    ]
  }
}
```

The `details` property is included for request validation errors when present;
other existing errors retain their current response shape. Use `400` for
malformed or invalid requests, `401` for missing or invalid authentication,
`403` for insufficient permission, `404` for missing resources, `409` for
conflicts, `413` for oversized payloads, and `500` for unexpected server
errors. Never return stack traces or internal exception details.

The existing health contracts are preserved: `/api/health` returns
`{ "status": "ok" }`, `/api/health/live` returns `{ "status": "alive" }`, and
`/api/health/ready` reports readiness without exposing internal details.

## Request validation and input policy

Validate request bodies, query strings, and route parameters with explicit
Zod schemas. Controllers should consume the parsed output from
`res.locals.validated`, not the original request properties.

- Required and empty values are governed by the schema: missing required
  fields fail, and strings are not trimmed or normalized unless the schema
  explicitly requests it.
- `z.object()` strips unknown object properties by default. Use
  `z.strictObject()` for API inputs where unknown properties should be
  rejected. Avoid loose/passthrough schemas for request data unless the
  endpoint specifically requires them.
- Do not use blanket coercion for query parameters. For numbers, validate a
  numeric string before transforming it; for booleans, explicitly accept
  `"true"` or `"false"` rather than applying JavaScript truthiness.
- Query parsers can represent repeated keys as arrays and bracket notation as
  nested objects. Accept those shapes only when the endpoint schema explicitly
  supports them.
- Treat `__proto__`, `constructor`, and `prototype` as untrusted property
  names. Strict schemas reject undeclared keys; default Zod object schemas
  strip them. Do not merge raw request objects into application objects.
- Validation does not replace authentication, authorization, output encoding,
  or database-level security.

Validation errors expose safe field paths and generic messages derived from
issue categories. Static paths are included only when they can be traced
through the schema; dynamic record or map keys use a wildcard, and ambiguous
paths fall back to the request section. They never echo submitted values or
arbitrary custom Zod messages.

## Pagination

Future collection endpoints should accept `page` (1-based, default `1`) and
`limit` (default `20`, maximum `100`). Return pagination metadata alongside
the data, for example:

```json
{
  "success": true,
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "totalItems": 0,
    "totalPages": 0
  }
}
```

## Request IDs, authentication, and authorization

The API generates an `X-Request-ID` for each request and returns it in the
response header for correlation with structured server logs. Clients may use
that ID when reporting a problem; it is not an authentication credential.

Future authenticated routes should use the documented bearer-token
authentication mechanism once implemented. Authorization must be checked
server-side for every protected resource and operation, including ownership
checks; authentication alone does not grant access.

## Dates and sensitive information

Represent API timestamps as ISO 8601 UTC strings with a `Z` suffix, for
example `2026-01-15T10:30:00.000Z`.

Never return credentials, access tokens, internal connection details, or raw
database errors. Do not log request bodies or sensitive resume data. Resume
content must remain private and must not be sent to an AI provider without
informing the user.
