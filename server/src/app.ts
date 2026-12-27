import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { env } from './config/env.js'
import { errorHandler } from './middleware/errorHandler.js'
import { notFoundHandler } from './middleware/notFoundHandler.js'
import { requestLogger } from './middleware/requestLogger.js'
import { apiRouter } from './routes/index.js'

const app = express()

app.use(requestLogger)
app.use(helmet())
app.use(cors({
  exposedHeaders: ['X-Request-ID'],
  origin(origin, callback) {
    if (!origin || origin === env.CORS_ORIGIN) {
      callback(null, true)
      return
    }

    callback(null, false)
  },
}))
app.use(express.json({ limit: '1mb' }))
app.use('/api', apiRouter)
app.use(notFoundHandler)
app.use(errorHandler)

export default app
