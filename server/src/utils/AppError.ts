import type { ValidationErrorDetail } from '../types/http.js'

export class AppError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly details?: ValidationErrorDetail[]

  constructor(
    message: string,
    statusCode: number,
    code: string,
    details?: ValidationErrorDetail[],
  ) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = code
    if (details) {
      this.details = details
    }
  }
}
