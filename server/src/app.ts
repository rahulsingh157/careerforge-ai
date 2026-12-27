import cors from 'cors'
import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { env } from './config/env.js'

const app = express()

app.use(helmet())
app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === env.CORS_ORIGIN) {
      callback(null, true)
      return
    }

    callback(null, false)
  },
}))
app.use(express.json())

app.get('/api/health', (_request, response) => {
  response.status(200).json({ status: 'ok' })
})

app.use((_request, _response, next) => {
  next(Object.assign(new Error('Route not found'), { status: 404 }))
})

const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
  const status =
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number' &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
      ? error.status
      : 500
  const message =
    status >= 500
      ? 'Internal server error'
      : error instanceof Error
        ? error.message
        : 'Request failed'

  response.status(status).json({ status: 'error', message })
}

app.use(errorHandler)

export default app
