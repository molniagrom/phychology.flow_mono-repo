export class AuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message)
    this.name = 'AuthError'
  }
}

export function isPgError(error: unknown): error is { code: string; constraint?: string } {
  return typeof error === 'object' && error !== null &&
    'code' in error && typeof error.code === 'string' &&
    (!('constraint' in error) || typeof error.constraint === 'string')
}
