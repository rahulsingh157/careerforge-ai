# CareerForge AI

CareerForge AI is an AI-powered career preparation platform. This repository
contains a React + TypeScript frontend in `client/` and an Express + TypeScript
API in `server/`.

## Prerequisites

- Node.js
- npm

## Setup

Configure the backend environment from the canonical server template:

```powershell
Copy-Item server\.env.example server\.env
```

`SESSION_SECRET` is mandatory before starting the API. Generate a
cryptographically random 64-character hexadecimal secret locally:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy the generated value into `SESSION_SECRET` in `server\.env`. Never commit,
publish, or share it, and use a different secret for each environment.
`SESSION_IDLE_TIMEOUT_MINUTES` defaults to 30, and
`SESSION_ABSOLUTE_TIMEOUT_HOURS` defaults to 12. The idle timeout must be
shorter than the absolute timeout.

Authentication configuration is implemented; authentication endpoints and
session handling remain under development.

The template uses a local MongoDB URI at `127.0.0.1`. Start a local MongoDB
instance before running the API, or replace `MONGODB_URI` in `server\.env`
with your MongoDB Atlas connection URI. Use your own credentials and do not
commit `server\.env`; it is ignored by Git. Never put real credentials in an
example file.

Install dependencies and run the API in a terminal:

```powershell
Set-Location server
npm install
npm run dev
```

In a second terminal, install dependencies and run the frontend:

```powershell
Set-Location client
npm install
npm run dev
```

Vite proxies requests under `/api` to the API at `http://localhost:5000`.
The health endpoint is available at <http://localhost:5000/api/health>.
Backend route, response, and validation conventions are documented in
[docs/api-conventions.md](docs/api-conventions.md).

## Build and start the API

```powershell
Set-Location server
npm run build
npm start
```

## Backend tests

Prepare the pinned MongoDB test binary before the first database test run.
This may require network access to the official MongoDB download source; it
does not start a MongoDB server:

```powershell
Set-Location server
npm run database:prepare
```

The regular test suite remains offline and does not start MongoDB. Database
tests use a disposable local MongoDB process bound to loopback:

```powershell
npm test
npm run test:database
npm run test:all
```

Build the frontend separately:

```powershell
Set-Location client
npm run build
```

## Documentation

- [API conventions](docs/api-conventions.md)
- [Authentication architecture (approved; implementation pending)](docs/authentication-architecture.md)
- [Authentication threat model (approved; implementation pending)](docs/authentication-threat-model.md)
- [Backend technical debt](docs/backend-technical-debt.md)
