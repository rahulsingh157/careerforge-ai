# Authentication Threat Model

## Scope

This document applies to browser-first registration, login, session restoration,
logout, password recovery, email verification, session storage, and future
private-resource authorization.

It describes planned Phase 4 controls. It does not represent implemented
authentication features.

## Protected assets

- password hashes and password credentials;
- normalized email addresses and account status;
- opaque session identifiers;
- CSRF state;
- password-reset and email-verification tokens;
- private resumes and future interview data;
- session-store availability;
- email delivery and account recovery channels;
- authentication audit logs.

## Trust boundaries

1. Browser and React application.
2. Browser to reverse proxy.
3. Reverse proxy to Express.
4. Express to MongoDB.
5. Express to session storage.
6. Express to email delivery provider.
7. Browser, proxy, and API to external networks.

Data crossing the API boundary must be validated. Session and account
authorization state must be resolved on the server.

## Assumptions

- The browser-first application uses HTTPS in production.
- MongoDB is available to the API and session store.
- Reverse proxy topology is a production requirement that remains unverified;
  it must be known and narrowly configured before IP-based controls.
- Future email delivery is outside the application process.
- The Phase 4 architecture is approved but not implemented.
- Multi-instance deployment must provide shared session and rate-limit state.

## STRIDE threat assessment

Likelihood uses proposed qualitative labels: Low, Medium, or High.

| ID | STRIDE category | Threat | Protected asset | Boundary | Impact | Likelihood | Proposed mitigation | Residual risk | Required verification test | Implementation status |
|---|---|---|---|---|---|---|---|---|---|---|
| T-01 | Spoofing | Session fixation | Account session | Browser/API/store | Attacker gains authenticated access | Medium | Regenerate session ID after login and privilege changes; rotate CSRF | Store or middleware implementation bugs | Login session-ID change and reuse test | Planned |
| T-02 | Spoofing | Session cookie theft or replay | Account session | Browser/API | Possession of a valid stolen session cookie may permit replay and authenticated access until the session expires or is revoked | Medium | HttpOnly, Secure, host-only cookie, 30-minute idle timeout, 12-hour absolute expiry, revocation | Browser malware or stolen device | Replay tests for expired, revoked, and otherwise invalidated sessions | Planned |
| T-03 | Spoofing | Email preregistration by an attacker | Email ownership and account | Browser/API/email | Attacker blocks or receives access to a legitimate owner | Medium | Ownership-first enrollment; password established by verified email owner | Email inbox or provider compromise | Registration race and verification ownership test | Planned |
| T-04 | Tampering | CSRF mutation | Account and resources | Browser/API | Password, profile, or resource changes | Medium | Synchronizer token, Origin/Referer checks, cookie policy | Token theft through XSS or malicious browser | Missing, stale, mismatched, and valid CSRF tests | Planned |
| T-05 | Tampering | Mass assignment | Account role and private fields | Browser/API/MongoDB | Privilege escalation or account mutation | Medium | Strict Zod schemas, server allowlists, no client role/owner fields | Future endpoint drift | Unknown-property and privilege-field tests | Partially addressed by existing Zod architecture |
| T-06 | Tampering | Session payload modification | Session principal and authVersion | Browser/store | Identity or authorization change | Low | Opaque signed cookie; authoritative server-side session record | Store compromise or secret leakage | Signed session tampering test | Planned |
| T-07 | Repudiation | Missing security audit trail | Account and abuse events | API/logging | Weak incident attribution | Medium | Structured request IDs and security events without credentials | Log retention and clock synchronization | Audit event correlation test | Existing foundations plus planned events |
| T-08 | Information disclosure | Account enumeration at login or registration | Email ownership | Browser/API | Identity discovery | Medium | Generic login and registration responses; generic status and timing behavior | Timing and provider behavior | Enumeration response test | Planned |
| T-09 | Information disclosure | Password reset enumeration | Account existence | Browser/API/email | Identity discovery and abuse | Medium | Generic reset response, no existing-account code | Provider metadata and timing | Reset enumeration test | Planned |
| T-10 | Information disclosure | Credential leakage in logs or responses | Password, hash, token, cookie | API/logging | Account takeover | Medium | Pino redaction, generic authentication errors, never log request bodies or encoded hashes; use sanitized internal diagnostics | Dynamic object and provider logging gaps | Existing redaction suite plus auth-specific tests for password and PHC exclusion | Partially implemented |
| T-11 | Information disclosure | Private resource ID disclosure | Resume or account resource | API/MongoDB | Cross-user data discovery | Medium | Ownership checks, concealed 404 where appropriate | Endpoint omissions | Cross-user resource matrix | Planned |
| T-12 | Information disclosure | Validation details | Email or account field values | Browser/API | Field/value and account discovery | Medium | Safe generic validation paths, existing Zod redaction | Non-auth endpoints inconsistency | Validation response test | Existing and planned |
| T-13 | Denial of service | Login abuse, Argon2 saturation, or inflated stored PHC costs | Authentication availability | Browser/API/MongoDB | CPU or memory exhaustion; authentication outage | High | IP/account throttles, bounded raw and normalized password input, allowlisted PHC algorithm and bounded cost checks before verification, representative cost benchmarking, and whole-password blocklist screening for new passwords | Shared networks, production cost tuning, and database integrity | Login limits; malformed/oversized PHC rejection; bounded-cost verification; password-policy and blocklist tests | Planned |
| T-14 | Denial of service | Password reset flooding | Email provider and account | Browser/email/API | Provider quota exhaustion and inbox flooding | High | IP/account throttling, resend cooldown, generic responses | Shared networks and legitimate resend difficulty | Reset flood test | Planned |
| T-15 | Denial of service | Verification resend flooding | Email provider | Browser/email/API | Provider quota exhaustion | Medium | Cooldown and IP/account limits | Provider outage | Verification resend test | Planned |
| T-16 | Denial of service | CSRF issuance flooding | Session store and API | Browser/API/store | Store churn and CPU exhaustion | Medium | IP throttling, bounded session creation, no-store responses | Legitimate multi-tab use | CSRF flood test | Planned |
| T-17 | Denial of service | Session-store outage | Authentication availability | API/store/MongoDB | All protected access unavailable | Medium | Fail closed, readiness semantics, bounded operations | MongoDB incident or store misconfiguration | Store outage integration test | Planned |
| T-18 | Denial of service | Rate-limit bypass or shared-state gap | Authentication abuse | Proxy/rate limiter | Abuse control bypass | Medium | Trusted proxy IP extraction, normalized IPv6, shared distributed state | NAT and proxy header misconfiguration | Proxy and distributed limiter test | Planned |
| T-19 | Elevation of privilege | Unauthorized resource access | Future private resources | API/MongoDB | Cross-user read/write/delete | Medium | Server-resolved principal, owner checks, deny-by-default | Missed endpoint or nested resource | Ownership matrix tests | Planned |
| T-20 | Elevation of privilege | Client-controlled role field | Account privilege | Browser/API/MongoDB | Unauthorized privileges | Medium | Reject role fields; server-only role or future permission state | Development drift | Mass-assignment test | Planned |
| T-21 | Elevation of privilege | Password reset replay | Account | Email/API/MongoDB | Account takeover | Medium | Token digest, 15-minute expiry, single use, authVersion increment | Email inbox compromise | Replay and concurrent reset test | Planned |
| T-22 | Elevation of privilege | Email verification replay | Email ownership | Email/API/MongoDB | Ownership bypass or pending account activation | Medium | 24-hour digest-only token, purpose separation, single use | Stale or reused link | Replay and expired-link test | Planned |
| T-23 | Elevation of privilege | Concurrent session invalidation | All account sessions | API/store/MongoDB | Stale session remains valid or valid session is invalidated unexpectedly | Medium | Atomic authVersion increment and server-side version comparison; authVersion mismatch is an explicit revocation check, not TTL expiration | Store race or transaction failure | Concurrent logout/reset request test | Planned |
| T-24 | Elevation of privilege | Password change without invalidating sessions | Account | API/store/MongoDB | Stolen session remains active | Medium | Increment authVersion and destroy or reject old sessions | Transaction/store failure | Password-change revocation test | Planned |

## Security controls by implementation status

### Existing Phase 3 protections

- Helmet security headers.
- Explicit CORS allowlisting.
- 1 MB JSON body limit.
- Zod request validation.
- Strict handling of prototype-key and unknown-property patterns.
- Pino structured logging and sensitive-field redaction.
- UUID request IDs.
- Centralized safe error handling.
- MongoDB connection startup/disconnect lifecycle.
- Graceful HTTP shutdown.
- Public health endpoints independent of authentication.

Evidence is in [app.ts](../server/src/app.ts),
[logger.ts](../server/src/config/logger.ts),
[validateRequest.ts](../server/src/middleware/validateRequest.ts),
[errorHandler.ts](../server/src/middleware/errorHandler.ts), and
[database.ts](../server/src/config/database.ts).

### Planned Phase 4 controls

- Argon2id password hashing.
- Server-side session middleware and MongoDB store.
- HttpOnly, Secure, SameSite cookie policy.
- Synchronizer-token CSRF.
- Login and registration abuse limits.
- Authenticated principal and ownership authorization.
- Password and verification token hashing.
- Auth-version session revocation.
- Email provider integration.
- Auth-specific unit, integration, and browser tests.

## Additional security considerations

### XSS

HttpOnly cookies reduce JavaScript access to session IDs, but XSS can still read
CSRF tokens, make state-changing requests, and expose account data. React output
must continue to rely on framework escaping, and CSP or other XSS controls must
be assessed before production.

### NoSQL injection

Strict Zod schemas and server-constructed Mongoose queries are required.
Auth endpoints must never merge raw request objects into queries or account
documents.

### TTL cleanup limitations

MongoDB TTL cleanup is eventual. It does not replace server-side idle,
absolute, and authVersion expiry checks. TTL indexes must only apply to
appropriate temporary session and auth-token collections.

### Email provider abuse

Verification and reset emails can create provider cost and deliverability abuse.
Provider selection, sandbox behavior, templates, bounce handling, retry policy,
and secret-free logging require review.

## Residual risks

- Argon2 parameters may need tuning after deployment benchmarking.
- Email inbox compromise remains a password-recovery risk.
- Shared networks make IP throttling susceptible to false positives.
- Browser malware or malicious extensions can affect HttpOnly sessions.
- XSS may expose CSRF tokens and account data.
- MongoDB TTL cleanup may lag; application expiry remains necessary.
- Cross-site hosting may require a cross-site cookie configuration.
- Distributed rate limits require separate infrastructure.
- Multi-document transactions may not be available or practical.

## Deferred mitigations

- MFA and WebAuthn.
- OAuth/social login.
- Device-management dashboard.
- Persistent remember-me sessions.
- Advanced RBAC.
- Redis-specific rate limiting.
- Breached-password providers.
- Native mobile authentication.
- Account anomaly detection.

## Required verification tests

- session fixation and session ID rotation;
- revoked session replay;
- CSRF missing, invalid, stale, and valid token behavior;
- login, reset, and registration account-enumeration behavior;
- Argon2 and password-policy behavior;
- concurrent registration and duplicate-index races;
- concurrent logout/reset with authVersion changes;
- password-reset and verification replay;
- replay of expired, revoked, and otherwise invalidated session cookies;
- store outage behavior;
- TTL cleanup and application-level expiry boundaries;
- login/reset/verification resend limits;
- reverse-proxy IP extraction;
- cross-user ownership access;
- mass assignment;
- Pino redaction and response exclusion;
- sensitive email-provider payloads.

Tests must use isolated databases and injected clocks. Production Atlas
credentials must not be used.
