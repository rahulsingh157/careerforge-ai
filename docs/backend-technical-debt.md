# Deferred backend technical debt

These items were identified in the Phase 3 architecture audit and are
intentionally deferred. They are not authentication features and were not
changed by the Phase 3 remediation.

## Module-load environment validation (F-02)

`src/config/env.ts` loads and validates the environment when imported. Invalid
configuration can therefore fail during module evaluation before the startup
function emits its structured `INVALID_ENVIRONMENT` event.

**Future verification:** run the built server in a child process with
synthetic invalid `PORT`, `NODE_ENV`, and production `CORS_ORIGIN` values.
Confirm it exits non-zero, emits the safe structured startup event, and never
includes the supplied values or secrets in output. Refactor configuration
initialization only as part of a separately scoped startup lifecycle change.

## Readiness probe cancellation and connection-pool churn (F-03)

Readiness performs a ping through the existing MongoDB connection and aborts
it after two seconds. The MongoDB driver documents that aborting during socket
I/O can close that socket; frequent timeouts may therefore create connection
re-establishment overhead.

**Future verification:** use an isolated local MongoDB or a controlled test
server to induce slow and timed-out pings at the expected deployment probe
frequency. Observe driver pool events, connection establishment rates, and
readiness latency, then select deployment intervals and concurrency controls
based on those measurements. Do not use production Atlas credentials for
routine load testing.

## Authentication architecture verification (Phase 4)

The following items are unresolved authentication decisions. They are planned
architecture concerns, not failures in the intentionally incomplete
authentication phase.

### Express session and connect-mongo compatibility (A-01)

Exact versions, Express 5 compatibility, TypeScript declarations, dependency
security, and session-store behavior for `express-session` and
`connect-mongo` remain unverified. Compatibility blocks Phase 4 session-store
implementation and must be reviewed before code work begins.

### Session-store connection ownership (A-02)

The selected session store must reuse or cleanly manage the existing MongoDB
connection. It must not leave an untracked live connection after Express
application import or during graceful shutdown. Ownership and close behavior
must be verified in milestone 4.6 and blocks session-store infrastructure.

### Deployment topology (A-03)

Production frontend and API domains, HTTPS termination, same-origin versus
cross-origin hosting, subdomain policy, and session cookie scope remain
unconfirmed. These decisions block final cookie configuration and browser
credentialed-request testing. They are deployment decisions rather than existing
Phase 3 defects.

### Reverse proxy trust (A-04)

The trusted proxy count and forwarded-header handling are unknown.
Unrestricted trust proxy configuration is not acceptable. Proxy trust verification
blocks production IP-based throttling and secure protocol handling.

### Email provider selection (A-05)

Password-reset and email-verification delivery require an external provider.
Provider selection, sandbox behavior, templates, bounces, retries, and logging
redaction block milestones 4.10 and 4.14. This is deployment and infrastructure
work rather than a current backend defect.

### Password policy, PHC validation, and Argon2id benchmark (A-06)

The password module now implements raw-input and Unicode validation, NFC
normalization, the 15-to-128-code-point new-password policy, and a replaceable
local whole-password blocklist boundary. Tests use synthetic entries only.
The Argon2id service hashes screened new passwords, normalizes login candidates
without applying enrollment strength or blocklist rules, checks a strict PHC
allowlist, and detects when a supported lower-cost hash needs rehashing.

Production enrollment remains blocked until a production screening dataset is
selected and its provenance, license, version, integrity, update process, and
packaging are approved. Authentication routes and services are not integrated.
Conditional persistence for rehashes remains deferred to authentication
services.

A controlled Windows x64 local benchmark was completed on 29 December 2026;
the run record is in [argon2-benchmark.md](./argon2-benchmark.md). Profile D
is provisional for development only. Production parameter selection remains
blocked on validation using the actual deployment runtime, hardware, and
resource limits. The local run did not record power mode or background
workload, and its small samples do not establish production performance.
Production validation must set an explicit CPU/memory budget and bounded
resource admission; authentication rate limits and abuse controls remain
required.

Before verification, reject malformed or unsupported PHC values and bound
algorithm, output length, encoded size, and cost parameters so stored cost
fields cannot cause unbounded work. The installed library's `needsRehash()`
does not detect algorithm-id or output-length changes, so those checks need
explicit coverage. Transparent cost-only rehashes must use conditional writes
to avoid replacing a concurrent password change and preserve
`passwordChangedAt` and `authVersion`.

Production dataset selection, endpoint integration, rate limiting, bounded
verification/resource admission, deployment-representative benchmark and
capacity validation, and conditional rehash-write race handling block
production password rollout in milestone 4.5. Pepper implementation remains
deferred pending a separate secret-lifecycle decision.

### Rate-limit tuning (A-07)

Exact registration, login, reset, resend, and CSRF thresholds remain
provisional. Thresholds block final abuse-prevention configuration and should
be confirmed through controlled load testing.

### Distributed rate limiting (A-08)

Redis or another shared limiter is not required for initial single-instance
development, but shared rate-limit state is required before multi-instance
production deployment. Redis or managed infrastructure selection blocks
horizontal-scaling rollout, not initial local implementation.

### MongoDB transaction support (A-09)

Atomic password-reset consumption across password, token, and authVersion
updates must verify deployment topology and MongoDB transaction support.
Transaction support blocks final password-reset implementation if separate
operations are found to be insufficient.

### Browser cookie verification (A-10)

The `__Host-careerforge.sid` cookie prefix, `Secure`, `SameSite`, credentialed
Fetch behavior, CORS, and preflight behavior require browser-level verification
after deployment domains are known. This blocks production cookie approval but
not initial local architecture documentation.
