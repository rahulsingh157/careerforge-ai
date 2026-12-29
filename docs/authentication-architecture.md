# Authentication Architecture

## 1. Document status

- **Status:** Phase 4.6 session, CSRF, and rate-limit infrastructure implemented; account flows and frontend integration remain pending.
- **Architecture baseline commit:** `9ce56bd`.
- **Phase 4.6 implementation baseline:** `45d97c6`.
- **Existing foundation:** Phase 3 backend architecture is complete.
- **Pre-Phase 4.6 reported baseline:** 549 passing tests across 22 files; this is historical and excludes the Phase 4.6 test additions.
- Session infrastructure and the CSRF bootstrap endpoint are implemented, but registration, login, logout, account authorization, and frontend authentication are not.

## 2. Goals and scope

The initial authentication architecture is browser-first:

- secure account registration;
- email ownership verification;
- password-based login;
- session restoration after browser reload;
- current-device logout;
- logout from all devices;
- password recovery;
- server-side authentication and authorization;
- future ownership checks for private resources such as resumes and interview data.

MFA, social login, advanced RBAC, device management, persistent remember-me sessions, and native mobile authentication are deferred.

## 3. Architecture decision record

### Selected approaches

| Decision | Approved direction | Rationale |
|---|---|---|
| Authentication state | Server-side sessions | Fits a browser-first web application and permits immediate server-side revocation |
| Session persistence | MongoDB-backed session storage | Reuses the existing MongoDB infrastructure and supports horizontal scaling |
| Password storage | Argon2id | Memory-hard password hashing provides an appropriate modern baseline |
| Browser credential | HttpOnly cookie | Keeps opaque session IDs out of application JavaScript |
| Mutation protection | Synchronizer-token CSRF | Adds a browser-aware control for state-changing cookie-authenticated requests |
| Frontend transport | Native Fetch | Avoids an unnecessary API-client dependency |
| Frontend state | React Context | Sufficient for the MVP while avoiding a state-management library |
| Authorization | Resource ownership checks | Supports least privilege without introducing complex role infrastructure |

These are context-dependent choices, not universal security conclusions.

### Alternatives considered

| Alternative | Benefits | Rejected or deferred reason |
|---|---|---|
| JWT access and rotating refresh tokens | Stateless access checks; useful for API/mobile clients | More complex browser storage, refresh revocation, rotation, replay, and logout handling |
| Managed authentication | Managed account, MFA, recovery, and provider operations | Increases provider coupling and cost; not required for the MVP |
| Redis-backed sessions | Fast session operations and established TTL behavior | Redis would add infrastructure; it is not required for initial single-instance development |
| Complex RBAC | Supports many roles and permissions | No product requirement exists yet; ownership-first authorization is simpler and less risky |

## 4. Technology selection

| Technology | Status | Notes |
|---|---|---|
| React | Existing | Frontend framework |
| TypeScript | Existing | Strict backend and frontend type checking |
| Express 5 | Existing | API framework |
| MongoDB | Existing | User, session, and temporary-token infrastructure |
| Mongoose | Existing | MongoDB integration |
| Zod | Existing | Request and environment validation |
| Pino | Existing | Structured logging and redaction |
| Vitest | Existing | Unit and integration tests |
| Supertest | Existing | HTTP integration tests |
| `express-session` | Installed and used | 1.19.0; TypeScript declarations 1.19.0 |
| `connect-mongo` | Installed and used | 6.0.0; reuses the Mongoose-managed MongoClient |
| Argon2id implementation | Installed and used | `argon2` 0.45.3; Profile D remains provisional for development only |
| `express-rate-limit` | Installed and used | 8.7.6; provisional IP-based limiters use process-local state |

These versions were inspected against the installed package APIs during Phase 4.6. Dependency security remains subject to routine audit and deployment review.

## 5. Architecture diagrams

### High-level architecture

```mermaid
flowchart LR
    Browser[Browser and React application]
    Proxy[Reverse proxy]
    API[Express API]
    Sessions[Session store]
    Users[(MongoDB users)]
    Tokens[(MongoDB auth tokens)]
    Email[Email delivery provider]

    Browser -->|HTTPS, credentials, CSRF header| Proxy
    Proxy --> API
    API --> Sessions
    API --> Users
    API --> Tokens
    API -->|verification and reset messages| Email
```

Public health endpoints remain independent of authentication sessions.

### Registration and email verification

```mermaid
sequenceDiagram
    actor Owner as Email owner
    participant Browser as React application
    participant API as Express API
    participant DB as MongoDB
    participant Mail as Email provider

    Browser->>API: GET /api/auth/csrf
    API-->>Browser: CSRF token
    Browser->>API: POST /api/auth/register with email
    API->>API: Validate CSRF, Zod input and abuse controls
    API->>DB: Normalize email and check account state
    API->>DB: Create or reuse pending account, passwordHash absent
    API->>API: Generate random verification token
    API->>DB: Store token digest and expiration
    API->>Mail: Send ownership-verification link
    Owner->>Browser: Open verification link
    Browser->>API: POST /api/auth/verify-email with token and password
    API->>API: Validate CSRF, token format and password
    API->>API: Hash password with Argon2id
    API->>DB: Atomically consume token, establish password, activate account
    API->>DB: Record emailVerifiedAt atomically
    API-->>Browser: Verified, but not automatically authenticated
```

### Login and session regeneration

```mermaid
sequenceDiagram
    actor User
    participant Browser as React application
    participant API as Express API
    participant Store as Session store
    participant DB as User collection

    User->>Browser: Submit email and password
    Browser->>API: POST login with CSRF header and credentials
    API->>API: Validate request and relevant IP/account abuse controls
    API->>API: Validate synchronizer CSRF token
    API->>DB: Look up normalized account and retrieve password hash
    API->>API: Verify password hash with Argon2id
    API->>DB: Check account status and emailVerifiedAt
    API->>Store: Regenerate session ID
    API->>Store: Initialize principal and authVersion
    API->>Store: Initialize created, idle and absolute timestamps
    API->>API: Rotate CSRF state
    API->>Store: Persist complete updated session
    Store-->>API: Persistence confirmed
    API-->>Browser: Safe public principal
    API-->>Browser: Set-Cookie: HttpOnly __Host session cookie
```

### Authenticated request lifecycle

```mermaid
sequenceDiagram
    participant Browser as React application
    participant API as Express API
    participant Store as Session store
    participant DB as MongoDB

    Browser->>API: Credentialed request plus CSRF where applicable
    API->>Store: Resolve opaque session ID
    Store-->>API: Session record
    API->>API: Check idle and absolute expiration
    API->>DB: Check account status and authVersion
    API->>API: Check ownership or permission
    API->>DB: Perform authorized operation
    API-->>Browser: Safe response
```

### Password reset and session revocation

```mermaid
sequenceDiagram
    actor User
    participant Browser as React application
    participant API as Express API
    participant DB as MongoDB
    participant Store as Session store
    participant Mail as Email provider

    Browser->>API: POST password reset request with email
    API->>DB: Validate abuse controls and store reset digest and 15-minute expiry
    API-->>Browser: Generic reset response
    API->>Mail: Send reset link
    User->>Browser: Open link and submit token and new password
    Browser->>API: POST password reset confirmation with CSRF header
    API->>API: Validate CSRF and password policy
    API->>DB: Validate token digest and expiry
    API->>API: Hash new password with Argon2id
    API->>DB: Atomically consume reset token, update hash and increment authVersion
    DB-->>API: Password reset state confirmed
    API-->>Browser: Password reset success without login
    Browser->>API: Subsequent authenticated request using old session
    API->>Store: Resolve session and read recorded authVersion
    API->>DB: Compare recorded authVersion with authoritative account state
    API-->>Browser: Rejection of stale session
    API-->>Browser: Recovery complete, no automatic login
```

## 6. Trust boundaries

### Browser

The browser is untrusted. Cookies are sent by the browser but can be replayed by any process capable of obtaining them. React must never treat client state as authorization. Authentication credentials and session IDs must not be stored in localStorage or sessionStorage.

### Express API

The API is the authorization boundary. It resolves the opaque session, loads authoritative account state, validates Zod schemas, evaluates ownership and permission, and produces safe responses. It must not trust client-provided role or owner fields.

### Reverse proxy

The proxy terminates or forwards HTTPS and may provide forwarded IP and protocol information. The Express deployment must use only explicitly trusted proxy configuration. Forwarded-IP abuse controls must be based on verified proxy topology, not arbitrary headers.

### MongoDB

MongoDB stores users, sessions, and temporary auth tokens. It is trusted for availability and durable state but must not contain raw passwords or raw recovery tokens.

### Session storage

The session store returns server-side session records. Expiration and account validity must be checked by application logic even if the store performs TTL cleanup.

### Email delivery provider

The provider is a separate trust boundary. Raw verification and reset tokens may pass through provider APIs and email infrastructure. They must not be logged or reused as account credentials. A provider outage must produce a safe generic result where enumeration is relevant.

## 7. Data model

The design uses three conceptual collections.

### USERS

| Field | Purpose | Sensitivity | Server-controlled | API response |
|---|---|---|---|---|
| `_id` | Account identity | Internal | Yes | Never expose raw database IDs unless an opaque public identifier is deliberately designed |
| `emailNormalized` | Login and unique identity | Personal | Derived by server | Only if needed by the account itself |
| `passwordHash` | Password verification | Critical secret | Yes | Never |
| `emailVerifiedAt` | Proof of email ownership | Personal | Yes | Account principal may safely include a derived verified boolean; omit timestamp unless needed |
| `status` | Account availability | Sensitive | Yes | Usually no |
| `authVersion` | Invalidate outdated sessions | Sensitive | Yes | Never |
| `passwordChangedAt` | Password lifecycle audit | Sensitive | Yes | Never |
| `createdAt` | Account audit timestamp | Internal | Yes | Rarely |
| `updatedAt` | Account update timestamp | Internal | Yes | Rarely |

#### Implemented User model email identity policy

The Phase 4.4 User model implements a shared email normalizer and canonical
email validation. Its MVP policy is:

- Accept the ASCII dot-atom local-part subset; reject quoted and unsupported
  Unicode local parts.
- Preserve local-part case, dots, and plus-addressing. No provider-specific
  alias transformations are applied.
- Convert domains to ASCII using Node.js IDNA handling, then lowercase the
  canonical domain.
- Reject control characters.
- Limit raw input to 1,024 JavaScript string code units before trimming, the
  local part to 64 ASCII characters, each canonical domain label to 63
  characters, the canonical domain to 253 characters, and the canonical email
  to 254 characters.

The User schema requires an already-canonical `emailNormalized` value and
declares one unique index on that field with simple binary collation. Database
integration tests verify the declared index and duplicate behavior on a
disposable MongoDB instance. This does not claim that an index has been
deployed to a live or production database.

Local-part case remains significant to the canonical identity, even though
different case variants may reach the same provider inbox. Normalization
establishes a stable identity key; it does not prove mailbox ownership.
`emailVerifiedAt` is a model field, while the verification endpoints and
mailbox-ownership lifecycle remain planned.

Every future identity flow, including registration, login, recovery, resend,
and verification, must reuse this same normalizer before account lookup or
write. Unique-index duplicate-key errors from concurrent registration attempts
must be translated into generic safe responses; registration must not return
an alternative duplicate-email status.

`emailVerifiedAt` derives verification state and avoids a redundant boolean.

An ownership-first pending account may exist before password establishment.
For this state, `passwordHash` may be absent. The account has no usable login
credential and cannot authenticate until verification atomically establishes
the password, records `emailVerifiedAt`, and activates the account.

Existing verified accounts must not be overwritten by a new registration
attempt. A later registration or resend request must produce the same generic
observable response and must not replace or expose the existing account's
password or verification state.

### SESSIONS

The `sessions` collection stores the express-session cookie metadata and the
minimal server-side fields `userId` (only when authenticated), `authVersion`,
`createdAtMs`, `lastSeenAtMs`, `absoluteExpiresAtMs`, and `csrfToken`. The
Mongo document `_id` is an HMAC-derived session key rather than the raw cookie
session identifier.

The session cookie identifies the record but must not contain identity or
authorization fields. Session records must not contain password hashes or raw
recovery tokens.

The `expires` field supports deployment-managed TTL cleanup, while the
application enforces idle and absolute expiration on each session lookup.

### AUTH_TOKENS

| Field | Purpose | Sensitivity |
|---|---|---|
| `_id` | Token record identity | Internal |
| `userId` | Account receiving the token | Personal |
| `tokenHash` | Digest of the cryptographically random token | Critical secret |
| `purpose` | `password_reset` or `email_verification` | Internal |
| `expiresAt` | Token expiration | Sensitive |
| `createdAt` | Token creation | Internal |

No raw password-reset or email-verification token is stored. Password-reset and email-verification tokens use separate purpose values or purpose-specific collections.

TTL indexes must not be added to permanent user-document expiration fields. TTL cleanup is appropriate for separate temporary session/auth-token records. Application expiry checks are always required.

## 8. Password security

The approved password implementation uses Argon2id.

A controlled local benchmark was completed on 29 December 2026; its results are
recorded in [argon2-benchmark.md](./argon2-benchmark.md). Profile D is the
provisional development configuration, not production approval. Final
production costs still require validation on representative deployment
hardware, within an explicit resource budget and abuse-control design. Hash
parameters must include a change strategy for future upgrades.

### Phase 4.5 implementation status

The password module implements primitive-input validation, malformed-Unicode
and control-character rejection, NFC normalization, the raw and normalized
size limits, and the 15-to-128-code-point new-password policy. Its local
blocklist boundary accepts explicit nonempty entries, normalizes them to NFC,
and performs exact case-sensitive whole-password matching. The repository
contains no selected production dataset; synthetic entries are test-only.
Production password enrollment is blocked until a production dataset's
provenance, license, version, integrity, update process, and deployment
packaging are approved and supplied. Missing or invalid screening data fails
closed.

The password service hashes only screened new passwords with explicit
Argon2id Profile D parameters and automatic random salts. Verification accepts
only bounded, structurally valid PHC values from a narrow profile allowlist.
The lower-cost compatible profile exercised by rehash tests is Argon2id with
`memoryCost=19456`, `timeCost=2`, `parallelism=1`, `hashLength=32`, version 19,
and an automatic 16-byte salt (benchmark Profile A). New hashes use Profile D.
The lower-cost profile's production retirement policy remains to be decided.
Rehash detection is implemented, but database writes are not. Authentication
routes and service integration are not yet implemented.

Production rollout also remains blocked on deployment-representative
benchmarking, authentication rate limits, bounded resource admission, and
conditional rehash writes that protect concurrent password changes.

### Proposed policy for new passwords

- Reject raw input longer than 1024 UTF-16 code units before normalization.
- Reject malformed Unicode and Unicode control characters.
- Normalize valid input to NFC.
- Require 15 to 128 Unicode code points after NFC normalization.
- Limit the normalized UTF-8 representation to 512 bytes.
- Preserve leading, trailing, and internal spaces. Do not trim or silently
  truncate.
- Permit passphrases and Unicode, and impose no arbitrary character-class
  composition rules.
- Support password managers, autofill, and paste in the browser UI.
- Do not force routine password rotation. Require a password change after
  confirmed compromise.

The implementation rejects Unicode General_Category `Cc`; unit tests cover C0,
DEL, and C1 controls. Do not reject all Unicode format or combining characters
by assumption. Unicode data behavior remains dependent on the supported Node
runtime and must be considered when changing that runtime.

Whole-password blocklist screening is required for every newly established or
changed password before production enrollment. Compare the entire normalized
password, not substrings. Screening must use a local list or a separately
reviewed privacy-preserving method; plaintext passwords must never be sent to a
third party. The implemented local boundary does not select or bundle a
production list.

### Validation and verification boundaries

New-password validation applies the current length, character, and blocklist
policy during ownership verification, password reset, and any future password
change. Login uses the same NFC normalization semantics as password
establishment, then verifies the complete normalized candidate against the
stored hash. Login must not reapply a newly strengthened enrollment minimum or
blocklist to an existing credential, since doing so could lock out users.
Normalization is part of the credential format: any future normalization
change requires a compatible verification or explicit migration/reset plan.

`password.policy.ts` implements raw-input checks, Unicode validation, NFC
normalization, normalized code-point/byte limits, and new-password validation.
`password.blocklist.ts` owns explicit screening data and whole-password
matching; `screenNewPassword` combines the new-password policy with that
screening boundary. Login must use normalization without invoking either the
new-password strength check or the blocklist.

`password.ts` implements the Argon2id hash/verify/rehash-detection wrapper and
encoded-PHC validation. It selects Argon2id explicitly and uses the library's
automatic random salt generation. Profile D is provisional for development;
final production costs remain pending deployment-representative benchmarking
and capacity validation.

Before calling Argon2 verification, reject malformed or unsupported PHC values
and bound their encoded length, algorithm, output length, and cost parameters.
Verification must not perform unbounded work based on cost fields read from a
stored string. The package's `needsRehash()` checks version, memory, time, and
parallelism, but does not check algorithm id or output length; the implemented
wrapper validates those properties explicitly and compares supported profiles
directly.

Malformed stored hashes and native errors must not reveal details to callers.
Authentication responses remain generic. Internal diagnostics may record a
sanitized error category and request ID, but must not include passwords,
encoded hashes, or raw native error text.

If a successful verification needs a cost-only rehash, the auth service must
conditionally update the record using the observed `passwordHash` and
`authVersion` so it cannot overwrite a concurrent password change. A cost-only
rehash updates only `passwordHash`; it preserves `passwordChangedAt` and
`authVersion`.

Pepper implementation is deferred. Do not add a pepper until its separate
secret-storage, rotation, and recovery lifecycle is reviewed.

Password verification must compare hashes safely and should avoid observable
handling differences for unknown accounts where practical. Authentication
failures must remain generic. Login UI and API responses must not reveal
whether an email is registered.

## 9. Registration and email verification

The planned registration lifecycle is:

1. Validate a strict Zod body containing only `email` without accepting role,
   owner, or password fields.
2. Apply IP and account-based abuse controls.
3. Normalize email consistently.
4. Use an ownership-first enrollment design.
5. Create only a pending account or enrollment record; do not accept or hash a
   permanent password during registration.
6. Generate a cryptographically random verification token.
7. Store only a digest and separate 24-hour proposed expiry.
8. Send the enrollment email once so the legitimate email owner can establish
   the password through verification.
9. On verification, validate CSRF and the token, accept `token` and `password`,
    hash the password inside the application, and atomically consume the token,
    establish the password, activate the account, and record `emailVerifiedAt`.
10. Do not create an authenticated session merely because verification succeeds.
11. Do not authenticate unverified accounts.

The proposed contract is:

- `POST /api/auth/register` with `email`, returning generic `202 Accepted`;
- `POST /api/auth/verify-email` with `token` and `password`;
- `POST /api/auth/verify-email/resend` with `email`, returning generic
  `202 Accepted`.

Verification links must not mutate account state through a GET request. The
verification POST validates CSRF and the token.

Registration and resend responses avoid enumeration and use identical
observable behavior for existing and new email addresses where enrollment
is relevant. Existing verified accounts cannot be overwritten by a new
registration attempt.

The exact enrollment UX and request payload details remain proposed and require
final confirmation before Step 4.10.

Resend behavior is throttled and uses a generic response.

Concurrent registration must tolerate a unique-index race and return the same generic registration result.

## 10. Session lifecycle

Phase 4.6 implements session-store, middleware, lifecycle-helper, and CSRF
bootstrap infrastructure. It does not implement login, logout, `/me`, or
account authorization.

### Pre-authentication session

`GET /api/auth/csrf` creates or reuses an anonymous session, generates a
32-byte cryptographically random synchronizer token, persists the session
before returning `{ success: true, data: { csrfToken } }`, and sends
`Cache-Control: no-store`. The token is stored in the server-side session and
is intended to remain in frontend memory only.

### Future authenticated session creation

The reusable helper regenerates the session identifier, rotates CSRF state,
records only `userId`, `authVersion`, and lifecycle timestamps, and initializes
idle and absolute expiry. No login endpoint currently calls this helper.

Session ID regeneration is required after login and after privilege-changing operations.

The MongoDB store uses the connected Mongoose MongoClient, the database
selected by that connection, and a dedicated `sessions` collection. Store
creation occurs after database connection and before the HTTP listener starts.
Importing the Express app does not connect to MongoDB, and runtime has no
MemoryStore fallback. Session IDs are HMAC-derived before being passed to
connect-mongo, so its optional debug logging does not receive raw IDs.

The installed connect-mongo `close()` method closes its supplied MongoClient.
The application therefore never calls store `close()`; Mongoose retains sole
ownership and closes the shared client after HTTP shutdown.

connect-mongo is configured with automatic cleanup disabled. It writes an
`expires` value and excludes expired records on lookup, but production must
provision the `sessions.expires` TTL index with `expireAfterSeconds: 0` through
an explicitly managed deployment operation. Runtime startup must not
automatically synchronize or destructively alter indexes.

### Timeouts and cookie renewal

Configured defaults:

- idle timeout: 30 minutes;
- absolute timeout: 12 hours.

Every auth-route request checks server-side timestamps. Idle expiry is enforced
at the configured boundary; idle renewal updates the cookie lifetime but caps
it at the remaining absolute lifetime. Browser expiry and MongoDB TTL cleanup
are supplemental, not authoritative.

Session middleware uses `resave: false` and `saveUninitialized: false`. Cookies
are HttpOnly, SameSite=Lax, Path=/, and Secure only in production; Domain is
omitted. Production's `__Host-` cookie therefore retains the required
host-only/path/secure attributes. No unconditional proxy trust is configured.

### Concurrent sessions and logout

Multiple concurrent sessions are allowed. Each is independent. Current-device logout destroys only the current session. Global logout increments `authVersion` and rejects old sessions.

Session races must be handled by server-side state checks and store operations; concurrent requests must not recreate invalidated authentication accidentally.

### Expiration and store failure

Idle and absolute expirations are checked on session lookup. An expired or
malformed lifecycle record is regenerated as an anonymous session, removing
any prior authenticated state and rotating the CSRF token. Store TTL cleanup
is supplemental.

If the session store fails:

- CSRF bootstrap and future protected authentication operations fail closed
  with a sanitized `503` response;
- `/api/auth/me` does not silently return `401`;
- public health endpoints remain unaffected.

### Secret rotation and shutdown

Session-secret rotation policy must support overlapping secret verification or a controlled re-login migration. The express-session cookie secret must be environment-configured.

The Express app must not establish a live database connection merely when imported. Session-store creation and cleanup must be owned by the server lifecycle:

- database or session store initialized after startup configuration;
- HTTP starts only after required infrastructure is ready;
- HTTP closes before database and store disconnection;
- shutdown timeout and repeated-signal behavior are preserved.

## 11. Global session revocation

Every authenticated session records the account's `authVersion`.

On logout-all or password reset:

1. increment `authVersion` atomically for the authoritative account record;
2. reject sessions with an older `authVersion`;
3. clean up invalid session records when appropriate.

The account lookup tradeoff is a database read on session validation. It provides stronger revocation than cookie-only invalidation. Logout-all and password-reset transactions must be designed to avoid incrementing success before password recovery state is valid.

## 12. Cookie policy

### Local HTTP development

- cookie name: `careerforge.sid`;
- `HttpOnly`;
- `Secure` disabled only for local HTTP development;
- `SameSite=Lax`;
- `Path=/`;
- `Domain` omitted;
- server-enforced idle and absolute expiration.

Browser exceptions and localhost handling can vary; final local behavior must be
verified in the target browser rather than assumed.

### Same-origin HTTPS production

- cookie name: `__Host-careerforge.sid`;
- `HttpOnly`;
- `Secure`;
- `SameSite=Lax`;
- `Path=/`;
- `Domain` omitted;
- server-enforced idle and absolute expiration.

Deployment cases:

| Deployment | Policy |
|---|---|
| Same-origin HTTPS | Preferred; host-only `__Host-` cookie |
| Cross-origin same-site | Separate origins may require subdomain/domain design and credentialed CORS; verify browser behavior |
| Cross-site | `SameSite=None` and `Secure` may be required, with greater CSRF and third-party-cookie risk |

Deployment-specific decisions include HTTPS termination, reverse-proxy trust, frontend/API domains, credentialed CORS, and third-party cookie behavior.

Unrestricted `trust proxy` is not approved.

## 13. CSRF protection

The synchronizer-token infrastructure is implemented:

1. Issue a cryptographically random, session-bound token before authentication.
2. Store the token or token state server-side.
3. Return it to React for in-memory use only.
4. Require the `X-CSRF-Token` header on future state-changing cookie-authenticated requests.
5. Validate the token with constant-time comparison.
6. Rotate it after login and privilege/session changes.
7. Reject missing, malformed, or invalid tokens safely with the same generic 403 response.

The reusable middleware also requires an exact configured Origin, or a matching
Referer origin when Origin is absent. No mutating authentication endpoint exists
yet, so the middleware is exercised through test-only routes rather than
registered production endpoints.

Missing or invalid CSRF tokens return `403` with a generic code such as `CSRF_TOKEN_INVALID`, without exposing expected token state. The frontend may request a fresh token on the dedicated CSRF endpoint.

CORS, HttpOnly, and SameSite are complementary controls. They do not replace synchronizer CSRF for mutating same-origin requests.

## 14. Password recovery

Password reset is planned with:

- generic reset responses;
- IP and account/email abuse controls;
- cryptographically random 256-bit-class tokens;
- digest-only database storage;
- proposed 15-minute expiration;
- single-use enforcement;
- password policy validation;
- global session invalidation;
- no automatic login after reset;
- no token or secret in logs or API responses.

For password-reset confirmation, the implementation must atomically evaluate and consume the token, update `passwordHash`, update `passwordChangedAt`, and increment `authVersion`. MongoDB transaction support and deployment topology must be verified before choosing cross-document atomicity.

Email-verification tokens use a separate proposed 24-hour expiration.

The reset and verification flows require a future email delivery provider. Provider selection, templates, bounce handling, and delivery failure behavior require separate verification.

## 15. Rate limiting

The following provisional IP controls are implemented with
`express-rate-limit`, standard RateLimit headers, generic 429 responses, and
IPv6-aware `/56` key normalization:

| Operation | Implemented IP starting policy | Remaining account-specific policy |
|---|---|---|
| Registration | 5 submissions/hour/IP | Account key not defined |
| Login | 10/minute/IP | 5/minute/account |
| CSRF issuance | 60/minute/IP | None |
| Password reset | 3/hour/IP | 3/hour/account/email |
| Verification resend | 1/minute/IP | 5/hour/account |

These thresholds remain provisional. Account-derived limits are not yet
connected because the corresponding account endpoints and safe normalized
account-key policy do not exist.

Controls must account for:

- shared networks and residential or corporate NAT;
- IPv6 normalization;
- trusted reverse-proxy IP extraction;
- account-lockout abuse;
- distributed deployments;
- limiter storage failure;
- sensitive logging.

The current express-rate-limit in-memory store is process-local. Redis is not
required for initial single-instance development, but shared rate-limit state
is required before multi-instance production deployment.

On limiter storage failure, the default policy must fail closed or degrade to a more restrictive safe behavior according to the security review.

## 16. Authorization

- Public: landing, CSRF issuance, registration, login, password reset, and email verification.
- Protected: session restoration and all future private resources.
- The principal is resolved only from server session and account state.
- Protected resources are deny-by-default.
- Ownership checks compare `ownerId` or equivalent server data against the authenticated principal.
- `ownerId` and role fields must never be accepted as privileged client-controlled fields.
- Future resume and interview resources must enforce ownership server-side.

Status policy:

- `401`: missing or invalid session.
- `403`: insufficient permission or invalid CSRF.
- `404`: concealed private resource where account enumeration or resource disclosure must be prevented.
- `429`: rate limit exceeded.
- `503`: authentication infrastructure unavailable.

## 17. Proposed API contracts

`GET /api/auth/csrf` is implemented. All other endpoint contracts below remain
planned.

| Endpoint | Method | Purpose | Authentication | CSRF | Proposed request fields | Success response/status | Main errors | Abuse controls | Cache |
|---|---|---|---|---|---|---|---|---|---|
| `/api/auth/csrf` | GET | Issue CSRF token (implemented) | Public | Bootstrap | None | `{ success: true, data: { csrfToken } }`, 200 | 429, 503 | IP | no-store |
| `/api/auth/register` | POST | Start ownership-first enrollment | Public | Required | `email` | Generic 202 | 400, 403, 429, 503 | IP/email | no-store |
| `/api/auth/login` | POST | Create authenticated session | Public | Required | `email`, `password` | Public principal, 200 | 400, 401, 403, 429, 503 | IP/account | no-store |
| `/api/auth/me` | GET | Restore session principal | Protected | Not applicable | None | Public principal, 200 | 401, 503 | Normal | no-store |
| `/api/auth/logout` | POST | Destroy current session | Protected | Required | None | 204 or safe success | 401, 403, 503 | Normal | no-store |
| `/api/auth/logout-all` | POST | Increment auth version and revoke sessions | Protected | Required | None | Safe success, 200/204 | 401, 403, 503 | Account | no-store |
| `/api/auth/password-reset/request` | POST | Request password reset | Public | Required | `email` | Generic 200 or 202 | 400, 403, 429, 503 | IP/account | no-store |
| `/api/auth/password-reset/confirm` | POST | Complete password reset | Public | Required | `token`, `password` | Safe success, 200 | 400, 403, 409, 429, 503 | IP/token | no-store |
| `/api/auth/verify-email` | POST | Verify email ownership and establish password | Public | Required | `token`, `password` | Safe success, 200 | 400, 403, 409, 429, 503 | IP/token | no-store |
| `/api/auth/verify-email/resend` | POST | Resend verification or enrollment email | Public | Required | `email` | Generic 202 | 400, 403, 429, 503 | IP/account | no-store |

The registration payload and ownership-first enrollment UX require confirmation before implementation. Existing and new valid registration submissions must produce identical observable behavior; no duplicate-email status code or account-existence disclosure is approved.

## 18. Frontend architecture

The frontend authentication state uses React Context and a native Fetch wrapper.

The wrapper will:

- send credentialed requests according to deployment policy;
- submit CSRF tokens in a header;
- honor server `Cache-Control: no-store` authentication responses and may use
  appropriate request cache settings;
- parse existing centralized error envelopes;
- preserve `X-Request-ID` for user support.

Session bootstrap calls `/api/auth/me`.

Authentication states:

| State | Meaning |
|---|---|
| `loading` | Session restoration is in progress |
| `authenticated` | `/me` resolved a valid server principal |
| `unauthenticated` | `/me` or logout established no authenticated session |
| `unavailable` | Authentication infrastructure returned `503` or could not be contacted |

An unavailable state must not automatically become unauthenticated.

Protected routes deny rendering private content while loading or unavailable unless a safe public fallback is appropriate.

Authentication credentials, session IDs, and bearer tokens must not be written to localStorage or sessionStorage.

## 19. Testing strategy

Phase 4.6 adds offline tests for CSRF bootstrap and validation, session
cookie/lifetime/regeneration behavior, fail-closed persistence, rate limits,
and startup ordering. A database test uses the existing disposable MongoDB
connection to verify session persistence, expiry filtering, destruction, and
shared-client ownership. The completed verification ran 543 offline tests
across 22 files and 27 database tests across 4 files; account-flow tests remain
future work.

Required test categories:

- unit tests for Argon2 hash and verification behavior;
- email normalization and password validation;
- duplicate registration race handling;
- login success and generic failure behavior;
- session regeneration and CSRF rotation;
- idle and absolute session expiry;
- global invalidation and `authVersion`;
- password and verification token replay;
- CSRF valid, missing, stale, and mismatched token behavior;
- cookie attributes;
- rate limiting and trusted proxy behavior;
- ownership enforcement;
- mass assignment and privileged field rejection;
- store outage handling;
- concurrent session invalidation;
- sensitive response and Pino log redaction;
- browser session restoration and protected-route behavior.

Tests must use mocks and isolated local databases. Production MongoDB Atlas credentials must never be used. Timing assertions should be avoided by injecting clocks or testing server-side timestamp helpers.

## 20. Implementation roadmap

1. **4.1D Architecture documentation** — documentation complete by this milestone.
2. **4.2 Dependency compatibility and security review** — verify package candidates and security posture.
3. **4.3 Authentication configuration** — environment, cookie, session, and secret validation.
4. **4.4 User schema and database constraints** — unique email index and account fields.
5. **4.5 Password hashing service** — Argon2id with a provisional local profile; production costs require deployment validation.
6. **4.6 Session-store infrastructure** — complete; shared Mongoose client, dedicated collection, and external TTL-index requirement.
7. **4.7 Session lifecycle** — infrastructure complete; account login/logout integration remains future work.
8. **4.8 CSRF protection** — token bootstrap and reusable validation complete; future mutation routes must apply the middleware.
9. **4.9 Authentication rate limiting** — provisional IP limiters complete; account limits and distributed state remain.
10. **4.10 Registration and email verification** — ownership-first enrollment.
11. **4.11 Login and session regeneration** — login and principal restoration.
12. **4.12 Authentication middleware and `/me`** — resolved principal.
13. **4.13 Logout and global invalidation** — current and all-session logout.
14. **4.14 Password recovery** — reset token lifecycle and revocation.
15. **4.15 Authorization and ownership** — deny-by-default private resources.
16. **4.16 Frontend API client and React Context** — session state.
17. **4.17 Authentication UI** — login, registration, recovery, and verification screens.
18. **4.18 Protected routes and restoration** — loading, unavailable, and authenticated states.
19. **4.19 Integrated security and regression audit** — focused security verification.
20. **4.20 Documentation and interview handbook** — final operation and learning notes.

Every implementation milestone requires relevant automated tests and explicit acceptance criteria.

## 21. Deferred features

- MFA;
- OAuth/social login;
- advanced RBAC;
- device-management dashboard;
- persistent remember-me sessions;
- native mobile authentication;
- Redis-specific infrastructure unless required.

## References

- [Local Argon2id benchmark record](./argon2-benchmark.md)
- [RFC 9106, Section 4: Parameter Choice](https://www.rfc-editor.org/rfc/rfc9106.html#section-4)
- [NIST SP 800-63B-4, Section 3.1.1.2, Password Verifiers](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/#passwordver)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- OWASP Cheat Sheet Series: authentication and session guidance
- Express.js session and proxy documentation
- MongoDB TTL and transaction documentation
- MDN HTTP Cookies, Fetch credentials, and CORS documentation

This proposed product policy is informed by these references; it does not
claim complete NIST SP 800-63B-4 compliance.
