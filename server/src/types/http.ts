export type ValidationErrorDetail = {
  field: string
  message: string
}

export type ErrorResponse = {
  success: false
  error: {
    code: string
    message: string
    details?: ValidationErrorDetail[]
  }
}
