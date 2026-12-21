export const adminCookie = 'pf_admin_session'

export const adminCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api/v1/admin',
} as const

// Only setting a cookie uses maxAge; clearCookie uses adminCookieOptions alone.
export const adminMaxAge = 8 * 60 * 60 * 1000
