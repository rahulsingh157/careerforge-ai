# Deferred backend technical debt

These items were identified in the Phase 3 architecture audit and are
intentionally deferred unless noted otherwise. They are not Phase 3
remediation defects. Authentication items A-01 and A-02 were resolved by
Phase 4.6.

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

The following items track authentication decisions and deployment work. They
are not failures in intentionally unfinished account-flow milestones.

### Express session and connect-mongo compatibility (A-01)

**Resolved in Phase 4.6.** The installed versions are `express-session`
1.19.0, `@types/express-session` 1.19.0, and `connect-mongo` 6.0.0. The
implemented middleware uses their installed APIs and passes the server's
strict TypeScript check and session tests. Dependency security remains subject
to routine audit.

### Session-store connection ownership (A-02)

**Resolved in Phase 4.6.** The Mongo store reuses the connected Mongoose
MongoClient and selected Mongoose database. Store creation follows database
connection; importing the Express app does not open a database connection.
The installed `MongoStore.close()` closes its supplied client, so the
application never calls it. HTTP shutdown precedes Mongoose disconnection,
which remains the sole owner of the shared client.

Automatic connect-mongo cleanup/index creation is disabled. See A-11 for the
remaining deployment-managed TTL index requirement.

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
packaging are approved. Password authentication routes and services are not
integrated. Conditional persistence for rehashes remains deferred to
authentication services.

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

Production dataset selection, endpoint/service integration, account-specific
abuse controls, bounded verification/resource admission,
deployment-representative benchmark and capacity validation, and conditional
rehash-write race handling block production password rollout in milestone
4.5. Phase 4.6 provides provisional IP rate-limit infrastructure but does not
complete password endpoint protection. Pepper implementation remains deferred
pending a separate secret-lifecycle decision.

### Rate-limit tuning (A-07)

Provisional IP thresholds are implemented for registration, login, reset,
verification resend, and CSRF bootstrap. Exact thresholds remain unvalidated,
and per-account limits remain pending because the relevant endpoint contracts
and account-key normalization policy do not exist. Confirm final limits
through controlled load testing before enabling account flows.

### Distributed rate limiting (A-08)

The current express-rate-limit store is process-local and suitable only for
single-instance development. Redis or another shared limiter is not required
for initial local development, but shared rate-limit state is required before
multi-instance production deployment. Redis or managed infrastructure
selection blocks horizontal-scaling rollout.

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

### Session TTL index deployment (A-11)

The connect-mongo store writes `sessions.expires` and rejects expired records
on lookup, while automatic TTL index creation is disabled. Production
deployment must explicitly provision and verify the `{ expires: 1 }` TTL index
with `expireAfterSeconds: 0`, and define ownership of that index operation.
Server-side idle and absolute expiration remain authoritative even when TTL
cleanup is delayed. This is a deployment operation, not a startup
`syncIndexes()` task.
