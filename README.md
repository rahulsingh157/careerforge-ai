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
