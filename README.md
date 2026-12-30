# CareerForge AI

Compare a resume with a job posting, turn a gap into a concrete editing task, and practice explaining a project in a three-round interview.

**[Try the public analyzer](https://careerforge-rahul.netlify.app/)** · [Open the invited workspace](https://careerforge-ai-seh9.onrender.com/login) · [Read the authentication design](docs/authentication-architecture.md)

The public analyzer runs in your browser without an account. The full workspace adds optional Gemini feedback, interview practice and saved reports. Registration is limited to invited email addresses.

## Try a comparison

Open the public analyzer and select **Try an example**, or paste these two short samples and choose **Compare skills**.

| Field | Sample text |
| --- | --- |
| Job description | Build React interfaces using TypeScript, CSS and REST APIs. We use Git and Vitest. |
| Resume | Built a React product search with responsive CSS and REST APIs. Tracked changes with Git. |

**Expected result — 67% coverage.** The resume mentions React, CSS, REST and Git. It leaves out TypeScript and Vitest. If you used Vitest, describe what you tested and what the test caught. Otherwise, keep it on the learning plan.

The analyzer counts each recognized skill once, including aliases such as React.js and React. It divides the number of matched skills by the number recognized in the posting. When the dictionary recognizes none, it withholds the percentage. A supported role title uses a preset list. A full job description gives a more specific comparison.

This percentage measures keyword overlap. It cannot establish proficiency, predict hiring outcomes or reproduce an employer’s ATS ranking.

## What happens to your data

| Action | Processing and storage |
| --- | --- |
| Import a PDF | PDF.js extracts text in the browser. Use a text-based PDF up to 5 MB and 10 pages. Scanned images require separate OCR. |
| Compare skills | The browser compares the text locally. Each field accepts up to 30,000 characters. Refreshing clears unsaved work. |
| Request an AI review | After confirmation, the server sends job and resume text to Gemini. The PDF stays in the browser. The review covers relevant experience, missing evidence, a suggested bullet and an interview question. |
| Practice an interview | Each submission requires separate consent. Gemini receives the round, question and answer. Feedback guides the next round. |
| Save a report | MongoDB stores the selected report text under your account. You can reopen, download or delete reports. Each account can save up to 20. |

Use synthetic or fully anonymized examples for cloud features. Review generated claims before putting them on a resume.

## Architecture

```mermaid
flowchart TD
    A[Netlify public analyzer] --> B[Browser PDF extraction and skill matching]
    C[React workspace on Render] --> B
    C -->|Same-origin API| D[Express and TypeScript]
    D -->|Accounts, sessions and reports| E[(MongoDB Atlas)]
    D -->|Verification email| F[Brevo]
    D -->|User-approved review or answer| G[Google Gemini]
```

The full application serves the Vite build and Express API from one Render service. The standalone preview shares the matching logic and runs independently of the backend.

### Account and report design

```mermaid
erDiagram
    ACCOUNT ||--o| VERIFICATION_RECORD : awaits
    ACCOUNT ||--o{ AUTHENTICATED_SESSION : opens
    ACCOUNT ||--o| REPORT_SHELF : owns
    REPORT_SHELF ||--o{ REPORT : embeds
```

This diagram shows logical relationships. Each report shelf is one MongoDB document keyed by account ID. A conditional update checks for a free slot and appends the report in the same operation, so concurrent saves cannot exceed the limit.

- **Registration** verifies email ownership before password creation. Verification records store token digests. Activation checks expiry and uses a transaction to prevent competing requests from both succeeding.
- **Authentication** uses Argon2id and MongoDB-backed sessions. Login rotates the session and CSRF token. Users can sign out of one session or revoke all sessions.
- **Request handling** includes input validation, origin and CSRF checks for mutations, rate limits and sanitized errors. A same-origin theme script preserves the Content Security Policy.
- **Pilot limits** include invitation-only access, a development password blocklist and no password recovery. See the [pilot guide](docs/render-pilot.md) and [threat model](docs/authentication-threat-model.md) before expanding access.

## Run locally

Use Node.js 22.23.2 and npm, matching the tested Windows setup. Start from the repository root.

### Browser-only preview

```sh
npm --prefix client ci
cd client
node preview/build.mjs
python -m http.server 5180 --bind 127.0.0.1 --directory preview/dist
```

Open [the local preview](http://127.0.0.1:5180/). This example uses Python 3 as a static file server.

### Full local demo

Install the client dependencies as above. In a new terminal at the repository root, prepare the test MongoDB binary once and start the local API.

```sh
cd server
npm ci
npx --no-install tsx scripts/prepareTestDatabase.ts
npx --no-install tsx scripts/demoAuth.ts
```

Keep the API running. In a second terminal from the repository root, start Vite.

```sh
cd client
npm run dev
```

1. Visit [local registration](http://localhost:5173/register) and enter `demo@example.com`.
2. Open the [local inbox](http://127.0.0.1:5099/) to set a unique demo password.
3. Sign in and try the sample comparison. Save a report, refresh and reopen it.
4. Sign out and revisit the dashboard to confirm that sign-in is required.

The API uses port 5000. Demo storage is disposable by default. Append `--persistent` to the demo command to retain local test data. Cloud feedback requires a server-side `CAREERFORGE_GEMINI_KEY`. Keep credentials out of client code and version control.

## Verification

Run from the repository root after installing dependencies and preparing the database binary.

```sh
npm --prefix server run test:typecheck
npm --prefix server run test:all
npm --prefix server run build
npm --prefix client run lint
npm --prefix client run build
cd server
node scripts/render.mjs --check
```

The recorded pilot run passed **611 backend tests** across 41 files, including 577 offline tests and 34 database tests. Coverage includes concurrent activation, account isolation, session revocation, report limits and AI consent checks. The launcher check uses synthetic settings. Live mail delivery, database connectivity and Gemini access require separate checks.

## Additional setup documentation

[Backend environment and setup guide](SETUP.md)
