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
