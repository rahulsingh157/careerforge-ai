# CareerForge AI

CareerForge AI is an AI-powered career preparation platform. This repository
contains a React + TypeScript frontend in `client/` and an Express + TypeScript
API in `server/`.

## Prerequisites

- Node.js
- npm

## Setup

From the repository root, copy the example environment file into the server
directory:

```powershell
Copy-Item .env.example server\.env
```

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
